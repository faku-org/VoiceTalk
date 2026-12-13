"""Detect and validate fixes for words glued together by the STT ("estoyprobandoavercómo...").

Fast speech makes some models drop the word boundaries. Spanish has no word that long, so a very long run of
letters means glued words. The fix is asked of the local LLM, and only accepted when it changed nothing but
spaces, case and punctuation: the letters must be the same, in the same order.
"""

from __future__ import annotations

import re

from .glossary import _key

# Longest legitimate Spanish words run to ~20 letters and are rare in speech.
GLUED_MIN_LETTERS = 20

_RUN = re.compile(r"[^\W\d_]+", re.UNICODE)


def has_glued_words(text: str) -> bool:
    return any(len(run) >= GLUED_MIN_LETTERS for run in _RUN.findall(text))


def is_pure_respacing(original: str, candidate: str) -> bool:
    """True when `candidate` has exactly the letters of `original` (ignoring case, accents, spaces, punctuation)."""
    a, b = _key(original), _key(candidate)
    return bool(a) and a == b
