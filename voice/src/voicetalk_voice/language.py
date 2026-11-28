"""Language guard for auto-detecting STT backends (Phonon).

Phonon picks the language per segment from the audio. On short or quiet speech ("Hola Ether",
and every interim text of a journal) it can flip to Russian or any of its other 24 languages. We
cannot hand it a language, so the output is checked against the user's allowed languages:
text written in a script none of them uses is rejected and re-decoded with a forced-language
backend (Canary).
"""

from __future__ import annotations

import unicodedata

DEFAULT_LANGUAGES: tuple[str, ...] = ("es", "en")

# Languages the forced fallback (Canary) can decode.
FALLBACK_LANGUAGES = ("es", "en", "de", "fr")

_SCRIPT_OF: dict[str, str] = {
    **dict.fromkeys(("es", "en", "pt", "fr", "de", "it", "nl", "ca", "pl", "ro", "sv", "da", "fi", "cs", "hu", "tr"), "LATIN"),
    **dict.fromkeys(("ru", "uk", "bg", "sr"), "CYRILLIC"),
    "el": "GREEK",
    "ar": "ARABIC",
    "he": "HEBREW",
    "ja": "CJK",
    "zh": "CJK",
    "ko": "HANGUL",
    "hi": "DEVANAGARI",
    "th": "THAI",
}
_SCRIPT_PREFIX = {
    "LATIN": "LATIN",
    "CYRILLIC": "CYRILLIC",
    "GREEK": "GREEK",
    "ARABIC": "ARABIC",
    "HEBREW": "HEBREW",
    "CJK": ("CJK", "HIRAGANA", "KATAKANA"),
    "HANGUL": "HANGUL",
    "DEVANAGARI": "DEVANAGARI",
    "THAI": "THAI",
}


def parse_languages(raw: str | None) -> tuple[str, ...]:
    """`"es,en"` to `("es", "en")`; empty or missing means the default."""
    langs = tuple(dict.fromkeys(p.strip().lower() for p in (raw or "").split(",") if p.strip()))
    return langs or DEFAULT_LANGUAGES


def allowed_scripts(languages: tuple[str, ...]) -> set[str]:
    return {_SCRIPT_OF.get(lang, "LATIN") for lang in languages}


def _script(ch: str) -> str:
    name = unicodedata.name(ch, "")
    return name.split(" ", 1)[0] if name else ""


def is_foreign(text: str, languages: tuple[str, ...]) -> bool:
    """True when most letters are in a script none of the allowed languages uses."""
    allowed = allowed_scripts(languages)
    prefixes: list[str] = []
    for key in allowed:
        value = _SCRIPT_PREFIX[key]
        prefixes.extend((value,) if isinstance(value, str) else value)
    letters = [ch for ch in text if ch.isalpha()]
    if not letters:
        return False
    foreign = sum(1 for ch in letters if _script(ch) not in prefixes)
    return foreign / len(letters) > 0.3


def fallback_language(languages: tuple[str, ...]) -> str:
    """First allowed language the forced backend can decode, else Spanish."""
    return next((lang for lang in languages if lang in FALLBACK_LANGUAGES), "es")
