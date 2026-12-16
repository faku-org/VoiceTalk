"""Local Caramel-2 text-to-speech: lazy engine loader + 48 kHz -> 24 kHz streaming resampler.

Served by the voice sidecar as ``POST /tts``. Core talks to it through ``CaramelLocalTts`` and receives
``pcm_s16le`` mono at 24 kHz, the sample rate every TTS provider of VoiceTalk speaks (ADR 0013).
The heavy imports (torch) happen inside the load thread, so an install without ``VT_CARAMEL_DIR``
never pays for them and STT starts as usual.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np

log = logging.getLogger(__name__)

SOURCE_SAMPLE_RATE = 48000
TTS_SAMPLE_RATE = 24000
VOICE_IDS = ("caramel-2-female", "caramel-2-male")
DEFAULT_VOICE = VOICE_IDS[0]
MAX_TEXT_CHARS = 2000
LOAD_WAIT_S = 25.0


class Resampler48to24:
    """Streaming 48 kHz float32 -> 24 kHz pcm_s16le bytes: windowed-sinc low-pass + 2:1 decimation.

    Carries the FIR history and the decimation phase between chunks, so chunk boundaries are inaudible.
    Linear-phase FIR adds ~0.65 ms of constant delay, irrelevant for speech.
    """

    TAPS = 63
    # Caramel's raw vocoder output is quiet (peak ~0.5, RMS ~0.03). A fixed +5.5 dB gain with a soft knee
    # above 0.8 keeps it in line with cloud voices without hard-clipping the odd peak.
    GAIN = 1.9
    KNEE = 0.8

    def __init__(self) -> None:
        n = self.TAPS
        t = np.arange(n, dtype=np.float64) - (n - 1) / 2.0
        cutoff = min(
            0.45, 11000.0 / SOURCE_SAMPLE_RATE
        )  # normalized cycles/sample, below the 12 kHz Nyquist
        h = 2.0 * cutoff * np.sinc(2.0 * cutoff * t) * np.hanning(n)
        h /= h.sum()
        self._h = h.astype(np.float32)
        self._state = np.zeros(n - 1, dtype=np.float32)
        self._pos = 0

    def process(self, chunk: Any) -> bytes:
        x = np.asarray(chunk, dtype=np.float32).reshape(-1)
        if x.size == 0:
            return b""
        ext = np.concatenate([self._state, x])
        y = np.convolve(
            ext, self._h, mode="valid"
        )  # same length as x, aligned to input samples
        self._state = ext[-(self._h.size - 1) :].copy()
        out = y[(-self._pos) % 2 :: 2]
        self._pos += y.size
        out = out * self.GAIN
        over = np.abs(out) > self.KNEE
        if np.any(over):
            sign = np.sign(out[over])
            mag = np.abs(out[over])
            out[over] = sign * (
                self.KNEE
                + (1.0 - self.KNEE) * np.tanh((mag - self.KNEE) / (1.0 - self.KNEE))
            )
        out = np.clip(out, -1.0, 1.0)
        return (out * 32767.0).astype("<i2").tobytes()


class CaramelTts:
    """Caramel-2 engine loaded once in a background thread; one synthesis at a time (shared GPU)."""

    def __init__(self, weights_dir: Path) -> None:
        self.weights_dir = Path(weights_dir)
        self.status = "loading"
        self.error: str | None = None
        self._engine: Any = None
        self._lock = threading.Lock()
        self._ready = threading.Event()
        self._started = False
        self._start_lock = threading.Lock()

    def _device(self) -> str:
        return "cuda"

    def start(self) -> None:
        """Idempotent: spawns the loader thread (or reports a missing weights dir at once)."""
        with self._start_lock:
            if self._started:
                return
            self._started = True
        if not (self.weights_dir / "model.safetensors").is_file():
            self.status = "error"
            self.error = "caramel weights not found"
            self._ready.set()
            return
        threading.Thread(target=self._load, name="caramel-load", daemon=True).start()

    def _load(self) -> None:
        try:
            import torch

            from .caramel_engine import CaramelEngine

            engine = CaramelEngine(self.weights_dir)
            if not torch.cuda.is_available():
                log.warning("caramel-2 running without CUDA (slow)")
            self._engine = engine
            self.status = "ready"
            self.error = None
            log.info(
                "caramel-2 ready on %s",
                torch.cuda.get_device_name(0) if torch.cuda.is_available() else "cpu",
            )
        except Exception as exc:  # noqa: BLE001 - surfaced in /tts and /health
            log.exception("caramel-2 load failed")
            self.status = "error"
            self.error = f"{type(exc).__name__}: {exc}"[:300]
        finally:
            self._ready.set()

    def wait_ready(self, timeout: float = LOAD_WAIT_S) -> bool:
        return self._ready.wait(timeout)

    def stream(
        self, text: str, voice: str = DEFAULT_VOICE, stop: threading.Event | None = None
    ) -> Iterator[bytes]:
        """Yield pcm_s16le mono 24 kHz chunks. Serialized: a second request waits for the first to finish."""
        with self._lock:
            if self.status != "ready" or self._engine is None:
                raise RuntimeError(f"tts not ready: {self.status}")
            resampler = Resampler48to24()
            it = self._engine.stream(text, voice)
            try:
                for chunk in it:
                    if stop is not None and stop.is_set():
                        return
                    data = resampler.process(chunk)
                    if data:
                        yield data
            finally:
                close = getattr(it, "close", None)
                if close is not None:
                    close()
