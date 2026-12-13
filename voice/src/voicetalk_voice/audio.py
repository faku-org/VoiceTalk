"""Level handling for audio on its way to the STT model."""

from __future__ import annotations

import numpy as np

# Speech at a normal distance sits around 0.05-0.15 RMS. Under QUIET_RMS the models start to guess
# ("No sé qué decir" whispered came back as "Ba niech kozas?"), so those segments are brought up.
QUIET_RMS = 0.03
TARGET_RMS = 0.06
MAX_GAIN = 12.0
# Below this it is room noise, not a quiet voice: amplifying it only makes the model invent words.
NOISE_FLOOR_RMS = 0.002
CEILING = 0.99


def rms(audio: np.ndarray) -> float:
    if audio.size == 0:
        return 0.0
    return float(np.sqrt(np.mean(np.square(audio, dtype=np.float64))))


def normalize_level(audio: np.ndarray) -> np.ndarray:
    """Raise a quiet segment to a normal level. Loud enough audio and near-silence come back untouched."""
    level = rms(audio)
    if level >= QUIET_RMS or level < NOISE_FLOOR_RMS:
        return audio
    gain = min(TARGET_RMS / level, MAX_GAIN)
    return np.clip(audio * gain, -CEILING, CEILING).astype(np.float32)
