"""Spike: transcribe wavs with Cohere Transcribe 2 (2B) or its Nano (450M), GPU, Spanish.

The model needs transformers from git main (not in a release yet), so run with:

  uv run --with "transformers @ git+https://github.com/huggingface/transformers" \
    python stt_cohere.py [--model CohereLabs/cohere-transcribe-2.0-nano] [--mode clean] out/tts/*.wav

Reports load time, per-file latency, peak VRAM, and WER when the file stem is a known reference (u1..u4, ref).
"""
import argparse, re, sys, time
import torch
from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

REFS = {  # same texts as make_audio.ps1
    "ref": "Hola, soy la voz de referencia. Estoy leyendo un texto tranquilo para que el modelo aprenda cómo hablo, con pausas naturales y un ritmo pausado.",
    "u1": "Hola, ¿cómo estás? Me llamo Faku.",
    "u2": "Estoy probando una aplicación de voz que armé. ¿Qué te parece la idea de charlar con una computadora?",
    "u3": "Contame algo interesante sobre la historia de Buenos Aires.",
    "u4": "Che, ¿te acordás cómo se llama mi perro?",
}


def words(s: str) -> list[str]:
    return re.sub(r"[^\w\s]", "", s.lower()).split()


def wer(ref: str, hyp: str) -> float:
    r, h = words(ref), words(hyp)
    d = list(range(len(h) + 1))
    for i, rw in enumerate(r, 1):
        prev, d[0] = d[0], i
        for j, hw in enumerate(h, 1):
            prev, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, prev + (rw != hw))
    return d[len(h)] / max(len(r), 1)


ap = argparse.ArgumentParser()
ap.add_argument("files", nargs="+")
ap.add_argument("--model", default="CohereLabs/cohere-transcribe-2.0")
ap.add_argument("--mode", default="clean", choices=["clean", "verbatim"])
ap.add_argument("--language", default="es", help="language code, or 'auto'")
args = ap.parse_args()
lang = None if args.language == "auto" else args.language

t = time.perf_counter()
processor = AutoProcessor.from_pretrained(args.model)
model = AutoModelForSpeechSeq2Seq.from_pretrained(args.model, dtype=torch.bfloat16).to("cuda")
load = time.perf_counter() - t
vram_model = torch.cuda.memory_allocated() / 2**30


def run(path: str) -> str:
    inputs = processor.apply_transcription_request(path, language=lang, transcript_mode=args.mode)
    inputs = inputs.to(model.device, dtype=model.dtype)
    out = model.generate(**inputs)
    text = processor.decode(out, skip_special_tokens=True, audio_chunk_index=inputs["audio_chunk_index"])[0]
    torch.cuda.synchronize()
    return text


run(args.files[0])  # warmup
torch.cuda.reset_peak_memory_stats()
scores = []
for path in args.files:
    t = time.perf_counter()
    text = run(path)
    ms = 1000 * (time.perf_counter() - t)
    stem = re.sub(r"\.\w+$", "", path.replace("\\", "/").rsplit("/", 1)[-1])
    w = f" WER {100 * wer(REFS[stem], text):.1f}%" if stem in REFS else ""
    if stem in REFS:
        scores.append(wer(REFS[stem], text))
    print(f"[{args.model.split('/')[-1]} {args.mode} {ms:.0f} ms{w}] {path}\n{text}\n")

mean = f", mean WER {100 * sum(scores) / len(scores):.1f}%" if scores else ""
print(f"load {load:.1f}s, weights {vram_model:.2f} GiB, peak {torch.cuda.max_memory_allocated() / 2**30:.2f} GiB{mean}", file=sys.stderr)
