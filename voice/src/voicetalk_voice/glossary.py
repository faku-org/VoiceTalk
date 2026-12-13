"""Deterministic post-correction of STT text against a user glossary.

Matching is case- and accent-insensitive on word n-grams (up to 3 words), with
spaces removed before comparing, so "voice talk" matches "VoiceTalk". Exact
matches (the term or a listed mis-hearing) always apply. A phonetic match applies
when a span sounds like a term in Spanish ("Heater" ~ "Ether"). Fuzzy matches apply
only to keys of at least `min_fuzzy_len` characters and similarity >= threshold.
"""

from __future__ import annotations

import difflib
import re
import tomllib
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

_WORD = re.compile(r"\w+")
_MAX_NGRAM = 3


def _key(text: str) -> str:
    """Lowercase, strip accents, keep only letters and digits."""
    decomposed = unicodedata.normalize("NFKD", text)
    stripped = "".join(c for c in decomposed if not unicodedata.combining(c))
    return "".join(c for c in stripped.casefold() if c.isalnum())


_PHONETIC_MIN_LEN = 4


def phonetic_key(text: str) -> str:
    """Rough Spanish sound of a word: what the ear hears, not how it is spelled.

    "Heater" and "Ether" both become "eter", "Cartecia" and "Cartesia" both "kartesia".
    """
    s = _key(text)
    for old, new in (("th", "t"), ("ph", "f"), ("ck", "k"), ("qu", "k"), ("ll", "y"), ("w", "u")):
        s = s.replace(old, new)
    s = s.replace("h", "")
    s = re.sub(r"c(?=[ei])", "s", s)
    s = s.replace("c", "k").replace("z", "s").replace("v", "b").replace("y", "i")
    # Vowel runs sound like one vowel to a Spanish ear ("ea" -> "e"); doubled consonants like one.
    s = re.sub(r"([aeiou])[aeiou]+", r"\1", s)
    return re.sub(r"([^aeiou])\1+", r"\1", s)


@dataclass(frozen=True)
class _Entry:
    canonical: str
    key: str


@dataclass
class Glossary:
    entries: dict[str, _Entry] = field(default_factory=dict)  # key -> entry
    sounds: dict[str, _Entry] = field(default_factory=dict)  # phonetic key -> entry
    fuzzy_threshold: float = 0.85
    min_fuzzy_len: int = 5

    @classmethod
    def from_toml(cls, path: Path) -> Glossary:
        data = tomllib.loads(path.read_text(encoding="utf-8"))
        glossary = cls(
            fuzzy_threshold=float(data.get("fuzzy_threshold", 0.85)),
            min_fuzzy_len=int(data.get("min_fuzzy_len", 5)),
        )
        for item in data.get("terms", []):
            term = str(item["term"])
            glossary.add(term, [str(m) for m in item.get("misheard", [])])
        return glossary

    def add(self, term: str, misheard: list[str]) -> None:
        entry = _Entry(canonical=term, key=_key(term))
        if not entry.key:
            return
        self.entries.setdefault(entry.key, entry)
        sound = phonetic_key(term)
        if len(sound) >= _PHONETIC_MIN_LEN:
            self.sounds.setdefault(sound, entry)
        for form in misheard:
            if _key(form):
                self.entries.setdefault(_key(form), entry)

    def with_terms(self, extra: list[tuple[str, list[str]]]) -> Glossary:
        """A copy with more terms (the user's own). Terms already in the base keep their canonical form."""
        merged = Glossary(
            entries=dict(self.entries),
            sounds=dict(self.sounds),
            fuzzy_threshold=self.fuzzy_threshold,
            min_fuzzy_len=self.min_fuzzy_len,
        )
        for term, misheard in extra:
            merged.add(term, misheard)
        return merged

    def correct(self, text: str) -> str:
        if not text or not self.entries:
            return text
        words = list(_WORD.finditer(text))
        out: list[str] = []
        cursor = 0  # char offset in `text` already copied to `out`
        i = 0
        while i < len(words):
            match = self._match_at(words, i)
            if match is None:
                i += 1
                continue
            entry, last = match
            out.append(text[cursor : words[i].start()])
            out.append(entry.canonical)
            cursor = words[last].end()
            i = last + 1
        out.append(text[cursor:])
        return "".join(out)

    def _match_at(self, words: list[re.Match[str]], i: int) -> tuple[_Entry, int] | None:
        # Longest span first, so "voice talk" wins over a shorter overlap.
        for n in range(min(_MAX_NGRAM, len(words) - i), 0, -1):
            last = i + n - 1
            key = _key(" ".join(w.group(0) for w in words[i : last + 1]))
            if not key:
                continue
            exact = self.entries.get(key)
            if exact is not None:
                return exact, last
            # Single words only: joined n-grams sound alike across word boundaries ("cartesia y" ~ "cartesia").
            sound = phonetic_key(key) if n == 1 else ""
            if len(sound) >= _PHONETIC_MIN_LEN and (heard := self.sounds.get(sound)) is not None:
                return heard, last
            # Fuzzy only on single words: joined n-grams fuzzy-match across word
            # boundary ("y voicetalk" ~ "voicetalk"). Multi-word forms must be listed.
            if n > 1 or len(key) < self.min_fuzzy_len:
                continue
            best = self._best_fuzzy(key)
            if best is not None:
                return best, last
        return None

    def _best_fuzzy(self, key: str) -> _Entry | None:
        best: _Entry | None = None
        best_score = self.fuzzy_threshold
        for candidate_key, entry in self.entries.items():
            if abs(len(candidate_key) - len(key)) > 1:  # keeps "cartesiano" from matching "cartesia"
                continue
            if len(candidate_key) < self.min_fuzzy_len:
                continue
            score = difflib.SequenceMatcher(None, key, candidate_key).ratio()
            if score >= best_score:
                best, best_score = entry, score
        return best
