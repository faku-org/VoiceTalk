"""Caramel-2 inference on PyTorch CUDA (port of the naklecha/caramel-2 MLX model).

Vendored inference code of the Apache-2.0 Caramel-2 release (see the repo NOTICE/LICENSE),
trimmed to the streaming path used by the voice sidecar. Weights are loaded from the original
Hugging Face safetensors; see ``CaramelEngine``.
"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path
from typing import Dict, Iterator, List, Optional, Tuple

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from safetensors.torch import load_file
from tokenizers import Tokenizer

VOICES = ("caramel-2-female", "caramel-2-male")
STYLES = {
    "normal": "",
    "thinking": "thoughtful and warm, speaking clearly with little pauses",
    "happy": "warm, smiling, cheerful tone",
    "excited": "joyful, warm and animated, speaking clearly at an easy pace",
    "serious": "serious, lower pitched, slow and restrained",
    "shout": "shouting loudly, projecting the voice over a long distance",
}
SCHEDULES = {
    "cosine125_180": ("cosine", 1.25, 1.80),
    "cosine130_185": ("cosine", 1.30, 1.85),
    "linear120_185": ("linear", 1.20, 1.85),
    "flat125": ("flat", 1.25, 1.25),
}
SAMPLE_RATE = 48000

BOS_ID = 1
AUDIO_START_ID = 101
PAUSE_TOKENS = {"<p:200>": 73442, "<p:500>": 73443, "<p:900>": 73444}
PAUSE_RE = re.compile("(" + "|".join(map(re.escape, PAUSE_TOKENS)) + ")")

DTYPE = torch.bfloat16
DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")


# ---------------------------------------------------------------------------
# Tokenizer
# ---------------------------------------------------------------------------


class CaramelTokenizer:
    def __init__(self, path: Path):
        self._tok = Tokenizer.from_file(str(path))

    def encode(self, text: str) -> List[int]:
        text = re.sub(r"\s+", " ", text.strip())
        if not text:
            raise ValueError("Input text cannot be empty.")
        ids = [BOS_ID]
        for chunk in PAUSE_RE.split(text):
            if chunk in PAUSE_TOKENS:
                ids.append(PAUSE_TOKENS[chunk])
            elif chunk.strip():
                ids.extend(
                    self._tok.encode(chunk.strip(), add_special_tokens=False).ids
                )
        return ids


# ---------------------------------------------------------------------------
# Caramel-2 Transformer Backbone (PyTorch)
# ---------------------------------------------------------------------------


def _rotate_half(x: torch.Tensor) -> torch.Tensor:
    half = x.shape[-1] // 2
    return torch.cat([-x[..., half:], x[..., :half]], dim=-1)


def _apply_rope(q: torch.Tensor, k: torch.Tensor, cos: torch.Tensor, sin: torch.Tensor):
    dtype = q.dtype
    qf, kf = q.float(), k.float()
    q = ((qf * cos) + (_rotate_half(qf) * sin)).to(dtype)
    k = ((kf * cos) + (_rotate_half(kf) * sin)).to(dtype)
    return q, k


class RotaryTable:
    def __init__(
        self,
        head_dim: int,
        theta: float,
        max_pos: int,
        orig_max_pos: int,
        short_factor: List[float],
        long_factor: List[float],
        cache_len: int,
    ):
        scale = max_pos / orig_max_pos
        factor = math.sqrt(1.0 + math.log(scale) / math.log(orig_max_pos))
        inv_freq = 1.0 / (
            theta ** (np.arange(0, head_dim, 2, dtype=np.float32) / head_dim)
        )
        ext = np.array(
            long_factor if max_pos > orig_max_pos else short_factor, dtype=np.float32
        )
        freqs = np.outer(np.arange(cache_len, dtype=np.float32), 1.0 / ext) * inv_freq
        angles = np.concatenate([freqs, freqs], axis=-1)
        self.cos = torch.tensor(
            np.cos(angles) * factor, dtype=torch.float32, device=DEVICE
        )
        self.sin = torch.tensor(
            np.sin(angles) * factor, dtype=torch.float32, device=DEVICE
        )

    def slice(self, length: int, offset: int = 0):
        return (
            self.cos[offset : offset + length][None, None, :, :],
            self.sin[offset : offset + length][None, None, :, :],
        )

    def at(self, pos):
        return (self.cos[pos].view(1, 1, 1, -1), self.sin[pos].view(1, 1, 1, -1))


class Attention(nn.Module):
    def __init__(self, hidden: int, heads: int, kv_heads: int, head_dim: int):
        super().__init__()
        self.heads = heads
        self.kv_heads = kv_heads
        self.head_dim = head_dim
        self.q_dim = heads * head_dim
        self.kv_dim = kv_heads * head_dim
        self.scale = head_dim**-0.5
        self.q_proj = nn.Linear(hidden, self.q_dim, bias=False)
        self.k_proj = nn.Linear(hidden, self.kv_dim, bias=False)
        self.v_proj = nn.Linear(hidden, self.kv_dim, bias=False)
        self.o_proj = nn.Linear(self.q_dim, hidden, bias=False)

    def forward(
        self,
        x: torch.Tensor,
        rope,
        causal: bool,
        past_kv: Optional[Tuple[torch.Tensor, torch.Tensor]] = None,
    ):
        B, L, _ = x.shape
        q = self.q_proj(x).reshape(B, L, self.heads, self.head_dim).transpose(1, 2)
        k = self.k_proj(x).reshape(B, L, self.kv_heads, self.head_dim).transpose(1, 2)
        v = self.v_proj(x).reshape(B, L, self.kv_heads, self.head_dim).transpose(1, 2)
        if rope is not None:
            q, k = _apply_rope(q, k, *rope)
        past_len = 0
        if past_kv is not None:
            past_len = past_kv[0].shape[2]
            k = torch.cat([past_kv[0], k], dim=2)
            v = torch.cat([past_kv[1], v], dim=2)
        mask = None
        if causal and (L > 1 or past_kv is not None):
            klen = past_len + L
            q_idx = torch.arange(L, device=x.device)[:, None]
            k_idx = torch.arange(klen, device=x.device)[None, :]
            mask = k_idx <= (past_len + q_idx)
        out = _sdpa(q, k, v, mask, self.scale)
        return self.o_proj(out.transpose(1, 2).reshape(B, L, self.q_dim)), (k, v)

    def step(
        self,
        x: torch.Tensor,
        rope,
        kc: torch.Tensor,
        vc: torch.Tensor,
        pos: torch.Tensor,
        mask: torch.Tensor,
    ):
        B = x.shape[0]
        q = self.q_proj(x).reshape(B, 1, self.heads, self.head_dim).transpose(1, 2)
        k = self.k_proj(x).reshape(B, 1, self.kv_heads, self.head_dim).transpose(1, 2)
        v = self.v_proj(x).reshape(B, 1, self.kv_heads, self.head_dim).transpose(1, 2)
        if rope is not None:
            q, k = _apply_rope(q, k, *rope)
        idx = torch.arange(kc.shape[2], device=x.device, dtype=torch.int32)[
            None, None, :, None
        ]
        w = idx == pos
        kc = torch.where(w, k, kc)
        vc = torch.where(w, v, vc)
        out = _sdpa(q, kc, vc, mask, self.scale)
        return self.o_proj(out.transpose(1, 2).reshape(B, 1, self.q_dim)), kc, vc


def _sdpa(q, k, v, mask, scale):
    """SDPA with grouped-query attention support via explicit KV head expansion."""
    if k.shape[1] != q.shape[1]:
        rep = q.shape[1] // k.shape[1]
        k = k.repeat_interleave(rep, dim=1)
        v = v.repeat_interleave(rep, dim=1)
    return F.scaled_dot_product_attention(q, k, v, attn_mask=mask, scale=scale)


class RMSNorm(nn.Module):
    def __init__(self, hidden: int, eps: float):
        super().__init__()
        self.eps = eps
        self.weight = nn.Parameter(torch.ones(hidden))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        xf = x.float()
        y = xf * torch.rsqrt(xf.pow(2).mean(dim=-1, keepdim=True) + self.eps)
        return (y * self.weight.float()).to(x.dtype)


class SwiGLU(nn.Module):
    def __init__(self, hidden: int, intermediate: int):
        super().__init__()
        self.intermediate = intermediate
        self.gate_proj = nn.Linear(hidden, intermediate, bias=False)
        self.up_proj = nn.Linear(hidden, intermediate, bias=False)
        self.down_proj = nn.Linear(intermediate, hidden, bias=False)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.down_proj(F.silu(self.gate_proj(x)) * self.up_proj(x))


class TransformerBlock(nn.Module):
    def __init__(
        self,
        hidden: int,
        intermediate: int,
        heads: int,
        kv_heads: int,
        head_dim: int,
        eps: float,
    ):
        super().__init__()
        self.self_attn = Attention(hidden, heads, kv_heads, head_dim)
        self.mlp = SwiGLU(hidden, intermediate)
        self.input_layernorm = RMSNorm(hidden, eps)
        self.post_attention_layernorm = RMSNorm(hidden, eps)

    def forward(
        self,
        x: torch.Tensor,
        rope,
        causal: bool,
        past_kv: Optional[Tuple[torch.Tensor, torch.Tensor]] = None,
    ):
        h, kv = self.self_attn.forward(self.input_layernorm(x), rope, causal, past_kv)
        x = x + h
        return x + self.mlp(self.post_attention_layernorm(x)), kv

    def step(
        self,
        x: torch.Tensor,
        rope,
        kc: torch.Tensor,
        vc: torch.Tensor,
        pos: torch.Tensor,
        mask: torch.Tensor,
    ):
        h, kc, vc = self.self_attn.step(
            self.input_layernorm(x), rope, kc, vc, pos, mask
        )
        x = x + h
        return x + self.mlp(self.post_attention_layernorm(x)), kc, vc


class TransformerStack(nn.Module):
    def __init__(
        self,
        hidden: int,
        intermediate: int,
        layers: int,
        heads: int,
        kv_heads: int,
        head_dim: int,
        eps: float,
        vocab_size: int = 0,
        rope: Optional[RotaryTable] = None,
    ):
        super().__init__()
        if vocab_size > 0:
            self.embed_tokens = nn.Embedding(vocab_size, hidden)
        self.layers = nn.ModuleList(
            [
                TransformerBlock(hidden, intermediate, heads, kv_heads, head_dim, eps)
                for _ in range(layers)
            ]
        )
        self.norm = RMSNorm(hidden, eps)
        self._rope = rope

    def forward(
        self,
        x: torch.Tensor,
        causal: bool = True,
        past_kvs: Optional[Tuple[torch.Tensor, torch.Tensor]] = None,
        pos_offset: int = 0,
    ):
        rope = (
            self._rope.slice(x.shape[1], pos_offset) if self._rope is not None else None
        )
        kvs = []
        for i, layer in enumerate(self.layers):
            past = (past_kvs[0][i], past_kvs[1][i]) if past_kvs is not None else None
            x, kv = layer.forward(x, rope, causal, past)
            kvs.append(kv)
        return self.norm(x), kvs

    def step(self, x: torch.Tensor, kcs, vcs, pos: torch.Tensor, mask: torch.Tensor):
        rope = self._rope.at(pos) if self._rope is not None else None
        nks, nvs = [], []
        for i, layer in enumerate(self.layers):
            x, kc, vc = layer.step(x, rope, kcs[i], vcs[i], pos, mask)
            nks.append(kc)
            nvs.append(vc)
        return self.norm(x), nks, nvs


class BottleneckQuantizer(nn.Module):
    def __init__(self, dim: int, latent_dim: int, scale: int):
        super().__init__()
        self.scale = float(scale)
        self.in_proj = nn.Linear(dim, latent_dim, bias=True)
        self.out_proj = nn.Linear(latent_dim, dim, bias=True)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        h = torch.tanh(self.in_proj(x))
        return self.out_proj(torch.round(h * self.scale) / self.scale)


class PatchEncoder(nn.Module):
    def __init__(
        self, cfg: dict, kv_heads: int, eps: float, rope: RotaryTable, feat_dim: int
    ):
        super().__init__()
        h = cfg["hidden_size"]
        self.special_token = nn.Parameter(torch.zeros(1, 1, 1, h), requires_grad=False)
        self.in_proj = nn.Linear(feat_dim, h, bias=True)
        self.encoder = TransformerStack(
            h,
            cfg["intermediate_size"],
            cfg["num_layers"],
            cfg["num_heads"],
            kv_heads,
            cfg["head_dim"],
            eps,
            rope=rope,
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        B, T, P, _ = x.shape
        h = self.in_proj(x)
        cls = self.special_token.to(h.dtype).expand(B, T, 1, h.shape[-1])
        out, _ = self.encoder(
            torch.cat([cls, h], dim=2).reshape(B * T, P + 1, h.shape[-1]), causal=False
        )
        return out[:, 0, :].reshape(B, T, -1)


class TimeMLP(nn.Module):
    def __init__(self, dim: int):
        super().__init__()
        self.linear_1 = nn.Linear(dim, dim, bias=True)
        self.linear_2 = nn.Linear(dim, dim, bias=True)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.linear_2(F.silu(self.linear_1(x)))


class FlowEstimator(nn.Module):
    def __init__(
        self, cfg: dict, kv_heads: int, eps: float, rope: RotaryTable, feat_dim: int
    ):
        super().__init__()
        h = cfg["hidden_size"]
        self.hidden = h
        self.in_proj = nn.Linear(feat_dim, h, bias=True)
        self.cond_proj = nn.Linear(feat_dim, h, bias=True)
        self.out_proj = nn.Linear(h, feat_dim, bias=True)
        self.time_mlp = TimeMLP(h)
        self.delta_time_mlp = TimeMLP(h)
        self.decoder = TransformerStack(
            h,
            cfg["intermediate_size"],
            cfg["num_layers"],
            cfg["num_heads"],
            kv_heads,
            cfg["head_dim"],
            eps,
            rope=rope,
        )

    def _sin_emb(self, val: float) -> torch.Tensor:
        half = self.hidden // 2
        freq = np.exp(
            np.arange(half, dtype=np.float32) * -(math.log(10000.0) / (half - 1))
        )
        ang = 1000.0 * float(val) * freq
        arr = np.concatenate([np.sin(ang), np.cos(ang)])[None, :]
        return torch.tensor(arr, dtype=DTYPE, device=DEVICE)

    def time_table(self, t_span: np.ndarray) -> torch.Tensor:
        dt0 = self.delta_time_mlp(self._sin_emb(0.0))
        table = torch.stack(
            [self.time_mlp(self._sin_emb(float(t))) + dt0 for t in t_span[:-1]], dim=0
        )
        return table[:, :, None, :]

    def velocity(
        self,
        x: torch.Tensor,
        both_mu: torch.Tensor,
        t_emb: torch.Tensor,
        both_cond: torch.Tensor,
    ) -> torch.Tensor:
        xp = self.in_proj(x)
        seq = torch.cat(
            [
                both_mu,
                t_emb.expand(both_mu.shape[0], 1, self.hidden),
                both_cond,
                torch.cat([xp, xp], dim=0),
            ],
            dim=1,
        )
        hidden, _ = self.decoder(seq, causal=False)
        return self.out_proj(hidden[:, both_cond.shape[1] + both_mu.shape[1] + 1 :, :])


class CaramelAcousticModel(nn.Module):
    def __init__(self, cfg: dict):
        super().__init__()
        b = cfg["backbone"]
        lm_rope = RotaryTable(
            b["head_dim"],
            b["rope_theta"],
            b["max_pos"],
            b["rope_orig_max_pos"],
            b["rope_short_factor"],
            b["rope_long_factor"],
            cfg["max_length"],
        )
        local_rope = RotaryTable(
            cfg["flow"]["head_dim"],
            b["rope_theta"],
            b["max_pos"],
            b["rope_orig_max_pos"],
            b["rope_short_factor"],
            b["rope_long_factor"],
            64,
        )
        self.base_lm = TransformerStack(
            b["hidden_size"],
            b["intermediate_size"],
            b["num_layers"],
            b["num_heads"],
            b["num_kv_heads"],
            b["head_dim"],
            b["rms_eps"],
            vocab_size=b["vocab_size"],
            rope=lm_rope,
        )
        self.residual_lm = TransformerStack(
            b["hidden_size"],
            b["intermediate_size"],
            b["residual_layers"],
            b["num_heads"],
            b["num_kv_heads"],
            b["head_dim"],
            b["rms_eps"],
            rope=None if b["residual_no_rope"] else lm_rope,
        )
        self.feat_encoder = PatchEncoder(
            cfg["encoder"], b["num_kv_heads"], b["rms_eps"], local_rope, cfg["feat_dim"]
        )
        self.estimator = FlowEstimator(
            cfg["flow"], b["num_kv_heads"], b["rms_eps"], local_rope, cfg["feat_dim"]
        )
        self.fsq_layer = BottleneckQuantizer(
            b["hidden_size"], cfg["fsq_dim"], cfg["fsq_scale"]
        )
        self.enc_to_lm_proj = nn.Linear(
            cfg["encoder"]["hidden_size"], b["hidden_size"], bias=True
        )
        self.lm_to_dit_proj = nn.Linear(
            b["hidden_size"], cfg["flow"]["hidden_size"], bias=True
        )
        self.res_to_dit_proj = nn.Linear(
            b["hidden_size"], cfg["flow"]["hidden_size"], bias=True
        )
        self.fusion_concat_proj = nn.Linear(
            b["hidden_size"] * 2, b["hidden_size"], bias=True
        )
        self.stop_proj = nn.Linear(b["hidden_size"], b["hidden_size"], bias=True)
        self.stop_head = nn.Linear(b["hidden_size"], 2, bias=False)

    def load_checkpoint(self, path: Path) -> None:
        raw = load_file(str(path), device="cpu")
        renamed = {
            (
                k[len("feat_decoder.") :]
                if k.startswith("feat_decoder.estimator.")
                else k
            ): v.to(DTYPE)
            for k, v in raw.items()
        }
        missing, unexpected = self.load_state_dict(renamed, strict=False)
        if missing or unexpected:
            raise RuntimeError(
                f"checkpoint mismatch: missing={missing[:10]} unexpected={unexpected[:10]}"
            )


# ---------------------------------------------------------------------------
# Caramel-2 Audio Vocoder (PyTorch)
# ---------------------------------------------------------------------------


def _snake(x: torch.Tensor, a: torch.Tensor) -> torch.Tensor:
    s = torch.sin(a * x)
    return x + (1.0 / (a + 1e-9)) * (s * s)


def _cconv(
    x: torch.Tensor,
    w: torch.Tensor,
    b: torch.Tensor,
    pad: int,
    dil: int = 1,
    groups: int = 1,
) -> torch.Tensor:
    if pad > 0:
        x = F.pad(x, (pad, 0))
    return F.conv1d(x, w, b, stride=1, padding=0, dilation=dil, groups=groups)


class CaramelVocoder:
    def __init__(self, path: Path, rates: List[int]):
        sd = {
            k: v.to(torch.float32).to(DEVICE)
            for k, v in load_file(str(path), device="cpu").items()
        }
        self.rates = rates

        def c1(w):  # MLX (out, k, in/g) -> torch (out, in/g, k)
            return w.permute(0, 2, 1).contiguous()

        def ct(w):  # MLX (out, k, in) -> torch (in, out, k)
            return w.permute(2, 0, 1).contiguous()

        def ch(t):  # MLX (1, 1, C) -> torch broadcastable (1, C, 1)
            return t.permute(0, 2, 1).contiguous()

        self.in0_w, self.in0_b, self.in0_g = (
            c1(sd["in0.w"]),
            sd["in0.b"],
            int(sd["in0.w"].shape[0]),
        )
        self.in1_w, self.in1_b = c1(sd["in1.w"]), sd["in1.b"]
        self.blocks = []
        for bi, stride in enumerate(rates):
            bp = f"b{bi}"
            pad = math.ceil(stride / 2)
            rus = []
            for ri, dil in enumerate((1, 3, 9)):
                rp = f"{bp}.r{ri}"
                rus.append(
                    (
                        ch(sd[f"{rp}.a0"]),
                        c1(sd[f"{rp}.w1"]),
                        sd[f"{rp}.b1"],
                        int(sd[f"{rp}.w1"].shape[0]),
                        dil,
                        6 * dil,
                        ch(sd[f"{rp}.a2"]),
                        c1(sd[f"{rp}.w3"]),
                        sd[f"{rp}.b3"],
                    )
                )
            self.blocks.append(
                (
                    ch(sd[f"{bp}.sr_scale"]),
                    ch(sd[f"{bp}.sr_bias"]),
                    ch(sd[f"{bp}.up_a"]),
                    ct(sd[f"{bp}.up_w"]),
                    sd[f"{bp}.up_b"].view(1, -1, 1),
                    stride,
                    pad * 2 - (stride % 2),
                    rus,
                )
            )
        self.out_a, self.out_w, self.out_b = (
            ch(sd["out.a"]),
            c1(sd["out.w"]),
            sd["out.b"],
        )

    @torch.no_grad()
    def decode(self, latents: torch.Tensor, state: Optional[dict] = None) -> np.ndarray:
        """Decode a full utterance or carry convolution history between live chunks."""
        # latents come in MLX layout (N, L, C); work internally in torch layout (N, C, L)

        def causal(key, x, w, b, pad, groups=1, dil=1):
            if state is not None:
                if key in state:
                    x = torch.cat([state[key], x], dim=2)
                else:
                    x = F.pad(x, (pad, 0))
                state[key] = x[:, :, -pad:]
                pad = 0
            return _cconv(x, w, b, pad=pad, dil=dil, groups=groups)

        x = latents.to(torch.float32).transpose(1, 2).contiguous()
        x = causal("in", x, self.in0_w, self.in0_b, 6, self.in0_g)
        x = _cconv(x, self.in1_w, self.in1_b, pad=0)
        for i, (sr_s, sr_b, up_a, up_w, up_b, stride, trim, rus) in enumerate(
            self.blocks
        ):
            x = _snake(x * sr_s + sr_b, up_a)
            x = F.conv_transpose1d(x, up_w, stride=stride, padding=0)
            if state is not None and trim:
                tail = x[:, :, -trim:].contiguous()
                x = x[:, :, :-trim]
                if i in state:
                    x = torch.cat([x[:, :, :trim] + state[i], x[:, :, trim:]], dim=2)
                state[i] = tail
            elif trim:
                x = x[:, :, :-trim]
            x = x + up_b
            for j, (a0, w1, b1, g1, dil, pad, a2, w3, b3) in enumerate(rus):
                y = causal((i, j), _snake(x, a0), w1, b1, pad, g1, dil)
                x = x + _cconv(_snake(y, a2), w3, b3, pad=0)
        x = torch.tanh(causal("out", _snake(x, self.out_a), self.out_w, self.out_b, 6))
        return x[0, 0, :].to(torch.float32).cpu().numpy()


# ---------------------------------------------------------------------------
# High-Level Caramel-2 Engine
# ---------------------------------------------------------------------------


def _guidance_schedule(
    n_steps: int, name: str = "cosine125_180"
) -> Tuple[np.ndarray, np.ndarray, int]:
    kind, lo, hi = SCHEDULES[name]
    t = np.linspace(1.0, 0.0, n_steps + 1, dtype=np.float32)
    t = t + (np.cos(math.pi / 2.0 * t) - 1.0 + t)
    zero = max(1, int((n_steps + 1) * 0.04))
    w = [0.0] * zero
    for i in range(n_steps - zero):
        u = i / max(1, n_steps - zero - 1)
        if kind == "cosine":
            u = (1.0 - math.cos(math.pi * u)) / 2.0
        elif kind == "flat":
            u = 0.0
        w.append(lo + (hi - lo) * u)
    return t, np.array(w, dtype=np.float32), zero


class CaramelEngine:
    def __init__(self, weights_dir: Path):
        self.weights_dir = weights_dir
        self.cfg = json.loads((weights_dir / "config.json").read_text())
        self.patch_size = int(self.cfg["patch_size"])
        self.feat_dim = int(self.cfg["feat_dim"])
        self.max_length = int(self.cfg["max_length"])

        self.tokenizer = CaramelTokenizer(weights_dir / "tokenizer.json")
        raw_voices = load_file(str(weights_dir / "voices.safetensors"), device="cpu")
        self.voices: Dict[str, Dict[str, object]] = {
            v: {
                "bk": raw_voices[f"{v}.bk"].to(DTYPE).to(DEVICE),
                "bv": raw_voices[f"{v}.bv"].to(DTYPE).to(DEVICE),
                "rk": raw_voices[f"{v}.rk"].to(DTYPE).to(DEVICE),
                "rv": raw_voices[f"{v}.rv"].to(DTYPE).to(DEVICE),
                "vec": raw_voices[f"{v}.vec"].to(torch.float32).numpy(),
            }
            for v in VOICES
            if f"{v}.bk" in raw_voices
        }
        self.model = CaramelAcousticModel(self.cfg)
        self.model.load_checkpoint(weights_dir / "model.safetensors")
        self.model.to(DTYPE).to(DEVICE).eval()
        self.vocoder = CaramelVocoder(
            weights_dir / "vocoder.safetensors", self.cfg["vocoder_rates"]
        )

        self._sched_cache: Dict[
            Tuple[int, str], Tuple[torch.Tensor, torch.Tensor, torch.Tensor, int]
        ] = {}

    def _get_schedule(self, n_steps: int, schedule: str = "cosine125_180"):
        key = (n_steps, schedule)
        if key not in self._sched_cache:
            t_span, w_np, zero = _guidance_schedule(n_steps, schedule)
            dts = torch.tensor(
                t_span[:-1] - t_span[1:], dtype=torch.float32, device=DEVICE
            )
            ws = torch.tensor(w_np, dtype=torch.float32, device=DEVICE)
            with torch.no_grad():
                t_embs = self.model.estimator.time_table(t_span)
            self._sched_cache[key] = (dts, ws, t_embs, zero)
        return self._sched_cache[key]

    def _flow_step(self, x, both_mu, t_emb, both_cond, w_s, dt_s):
        est = self.model.estimator
        b = x.shape[0]
        vel = est.velocity(x, both_mu, t_emb, both_cond)
        pos_v, neg_v = vel[:b], vel[b:]
        pf, nf = pos_v.float().reshape(b, -1), neg_v.float().reshape(b, -1)
        st = torch.sum(pf * nf, dim=1, keepdim=True) / (
            torch.sum(nf * nf, dim=1, keepdim=True) + 1e-8
        )
        base = neg_v * st.reshape(b, 1, 1).to(pos_v.dtype)
        diff = (pos_v - base).float()
        guided = base + (w_s * diff).to(pos_v.dtype)
        return x - dt_s.to(x.dtype) * guided

    def _ar_step(self, lm_h, pred_feat, pos, caches):
        m = self.model
        nb, nr = len(m.base_lm.layers), len(m.residual_lm.layers)
        bk, bv = list(caches[:nb]), list(caches[nb : 2 * nb])
        rk, rv = list(caches[2 * nb : 2 * nb + nr]), list(caches[2 * nb + nr :])
        stop = torch.argmax(m.stop_head(F.silu(m.stop_proj(lm_h))), dim=-1)
        emb = m.enc_to_lm_proj(m.feat_encoder(pred_feat[:, None, :, :]))
        cache_len = bk[0].shape[2]
        idx = torch.arange(cache_len, device=DEVICE, dtype=torch.int32)
        mask = idx <= pos
        mask = mask[None, None, None, :]
        nlm, nbk, nbv = m.base_lm.step(emb, bk, bv, pos, mask)
        nlm_q = m.fsq_layer(nlm)
        rin = m.fusion_concat_proj(torch.cat([nlm_q, emb], dim=-1))
        nres, nrk, nrv = m.residual_lm.step(rin, rk, rv, pos, mask)
        return (stop, nlm_q[:, 0, :], nres[:, 0, :], *nbk, *nbv, *nrk, *nrv)

    def _prepare_prefix(self, text: str, voice: str, style: str, schedule: str):
        if voice not in self.voices:
            raise ValueError(
                f"Unknown voice {voice!r}. Choose from: {', '.join(VOICES)}"
            )
        if style not in STYLES:
            raise ValueError(
                f"Unknown tone {style!r}. Choose from: {', '.join(STYLES)}"
            )
        if schedule not in SCHEDULES:
            raise ValueError(
                f"Unknown schedule {schedule!r}. Choose from: {', '.join(SCHEDULES)}"
            )

        prompt_text = f"({STYLES[style]}){text}" if STYLES[style] else text
        text_ids = self.tokenizer.encode(prompt_text) + [AUDIO_START_ID]
        v = self.voices[voice]
        ref_prefix_len = int(v["bk"].shape[3])

        prefix_len = ref_prefix_len + len(text_ids)
        cap = min(4096, 6 * (len(text_ids) - 1) + 10)
        cache_len = 512
        while cache_len < prefix_len + cap + 4:
            cache_len *= 2
        cache_len = min(cache_len, self.max_length)
        cap = min(cap, max(1, cache_len - prefix_len - 1))

        m = self.model
        tok = torch.tensor(
            np.array(text_ids, dtype=np.int32)[None, :],
            dtype=torch.int32,
            device=DEVICE,
        )
        text_emb = m.base_lm.embed_tokens(tok)
        enc_out, base_kvs = m.base_lm(
            text_emb,
            causal=True,
            past_kvs=(v["bk"], v["bv"]),
            pos_offset=ref_prefix_len,
        )
        lm_h = enc_out[:, -1, :]

        res_in = m.fusion_concat_proj(
            torch.cat([enc_out, torch.zeros_like(enc_out)], dim=-1)
        )
        res_out, res_kvs = m.residual_lm(
            res_in, causal=True, past_kvs=(v["rk"], v["rv"]), pos_offset=ref_prefix_len
        )
        res_h = res_out[:, -1, :]

        pad = cache_len - prefix_len
        caches = (
            *[F.pad(kv[0], (0, 0, 0, pad)) for kv in base_kvs],
            *[F.pad(kv[1], (0, 0, 0, pad)) for kv in base_kvs],
            *[F.pad(kv[0], (0, 0, 0, pad)) for kv in res_kvs],
            *[F.pad(kv[1], (0, 0, 0, pad)) for kv in res_kvs],
        )
        prefix_cond = torch.zeros(
            (1, self.patch_size, self.feat_dim), dtype=DTYPE, device=DEVICE
        )
        return lm_h, res_h, prefix_cond, caches, prefix_len, cap, cache_len

    def _patches(
        self, text: str, voice: str, seed: int, steps: int, style: str, schedule: str
    ) -> Iterator[torch.Tensor]:
        lm_h, res_h, prefix_cond, caches, prefix_len, cap, cache_len = (
            self._prepare_prefix(text, voice, style, schedule)
        )
        m = self.model
        torch.manual_seed(int(seed))
        dts, ws, t_embs, zero = self._get_schedule(steps, schedule)
        noise = torch.randn(
            (cap, 1, self.patch_size, self.feat_dim), dtype=DTYPE, device=DEVICE
        )

        for i in range(cap):
            mu = torch.cat(
                [m.lm_to_dit_proj(lm_h), m.res_to_dit_proj(res_h)], dim=-1
            ).reshape(1, 2, -1)
            both_mu = torch.cat([mu, torch.zeros_like(mu)], dim=0)
            cp = m.estimator.cond_proj(prefix_cond)
            both_cond = torch.cat([cp, cp], dim=0)

            x = noise[i]
            for j in range(zero, steps):
                x = self._flow_step(x, both_mu, t_embs[j], both_cond, ws[j], dts[j])
            pred = x

            pos = torch.tensor(prefix_len + i, dtype=torch.int32, device=DEVICE)
            out = self._ar_step(lm_h, pred, pos, caches)
            stop, lm_h, res_h, caches = out[0], out[1], out[2], out[3:]
            prefix_cond = pred
            yield pred
            if i > 2 and int(stop[0].item()) == 1:
                break

    def _patches_batch(
        self,
        text: str,
        voice: str,
        seed: int,
        steps: int,
        style: str,
        schedule: str,
        batch_size: int,
    ) -> list:
        """Generate `batch_size` seeds in parallel using one shared prefix prefill."""
        b = max(1, min(4, int(batch_size)))
        if b == 1:
            seq = list(self._patches(text, voice, seed, steps, style, schedule))
            return [(torch.cat(seq, dim=1), True)]

        lm_h, res_h, prefix_cond, caches, prefix_len, cap, cache_len = (
            self._prepare_prefix(text, voice, style, schedule)
        )
        m = self.model
        lm_h = lm_h.repeat(b, 1)
        res_h = res_h.repeat(b, 1)
        prefix_cond = prefix_cond.repeat(b, 1, 1)
        caches = tuple(c.repeat(b, 1, 1, 1) for c in caches)

        noises = []
        for k in range(b):
            torch.manual_seed(int(seed) + k)
            noises.append(
                torch.randn(
                    (cap, 1, self.patch_size, self.feat_dim), dtype=DTYPE, device=DEVICE
                )
            )
        noise = torch.cat(noises, dim=1)

        dts, ws, t_embs, zero = self._get_schedule(steps, schedule)

        seqs = [[] for _ in range(b)]
        done = [False] * b
        finish_lens = []
        runaway_cap = cap

        for i in range(cap):
            mu = torch.cat(
                [m.lm_to_dit_proj(lm_h), m.res_to_dit_proj(res_h)], dim=-1
            ).reshape(b, 2, -1)
            both_mu = torch.cat([mu, torch.zeros_like(mu)], dim=0)
            cp = m.estimator.cond_proj(prefix_cond)
            both_cond = torch.cat([cp, cp], dim=0)

            x = noise[i]
            for j in range(zero, steps):
                x = self._flow_step(x, both_mu, t_embs[j], both_cond, ws[j], dts[j])
            pred = x

            pos = torch.tensor(prefix_len + i, dtype=torch.int32, device=DEVICE)
            out = self._ar_step(lm_h, pred, pos, caches)
            stop, lm_h, res_h, caches = out[0], out[1], out[2], out[3:]
            prefix_cond = pred

            stops = stop.tolist()
            for k in range(b):
                if not done[k]:
                    seqs[k].append(pred[k : k + 1])
                    if i > 2 and int(stops[k]) == 1:
                        done[k] = True
                        finish_lens.append(i + 1)

            if all(done):
                break
            if len(finish_lens) >= (b + 1) // 2:
                runaway_cap = min(cap, int(np.median(finish_lens) * 1.35) + 4)
            if i + 1 >= runaway_cap:
                break

        return [(torch.cat(seqs[k], dim=1), done[k]) for k in range(b)]

    def stream(self, text: str, voice: str = VOICES[0]) -> Iterator[np.ndarray]:
        """Yield contiguous mono samples (48 kHz float32) as the model speaks, without writing a file."""
        state = {}
        pending = []
        with torch.no_grad():
            for patch in self._patches(text, voice, 697, 7, "normal", "cosine125_180"):
                pending.append(patch)
                if len(pending) == 2:  # 320 ms of audio
                    yield self.vocoder.decode(torch.cat(pending, dim=1), state)
                    pending.clear()
            if pending:
                yield self.vocoder.decode(pending[0], state)
