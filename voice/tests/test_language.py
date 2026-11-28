"""Language guard: Phonon auto-detects, so a flip to an unallowed script must not reach the user."""

from __future__ import annotations

import numpy as np
import pytest

from voicetalk_voice import engine as engine_module
from voicetalk_voice.engine import Engine
from voicetalk_voice.language import fallback_language, is_foreign, parse_languages

ES_EN = ("es", "en")
AUDIO = np.zeros(16_000, dtype=np.float32)


@pytest.mark.parametrize("text", ["Hola Ether", "¿Qué tal, cómo andás?", "hello there", "", "123 ..."])
def test_allowed_text_passes(text: str) -> None:
    assert not is_foreign(text, ES_EN)


@pytest.mark.parametrize("text", ["Привет, Ethер", "привет эфир", "你好", "مرحبا", "こんにちは"])
def test_foreign_script_is_flagged(text: str) -> None:
    assert is_foreign(text, ES_EN)


def test_allowing_russian_accepts_cyrillic() -> None:
    assert not is_foreign("привет", ("ru", "en"))


def test_parse_and_fallback() -> None:
    assert parse_languages(None) == ES_EN
    assert parse_languages(" ES, en ,es") == ES_EN
    assert fallback_language(("ru", "en")) == "en"
    assert fallback_language(("ru",)) == "es"


class Stub:
    def __init__(self, text: str) -> None:
        self.text = text
        self.calls = 0

    def load(self) -> None:
        pass

    def transcribe(self, audio: np.ndarray) -> str:
        self.calls += 1
        return self.text


@pytest.fixture(autouse=True)
def no_vad(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(engine_module, "load_silero_vad", lambda: object())


def _engine(main: Stub, forced: Stub, langs: tuple[str, ...] = ES_EN) -> tuple[Engine, list[str]]:
    asked: list[str] = []

    def fallback(lang: str) -> Stub:
        asked.append(lang)
        return forced

    engine = Engine("phonon", factory=lambda _m: main, languages=langs, fallback_factory=fallback)
    engine.load()
    return engine, asked


def test_russian_flip_is_redecoded_forced() -> None:
    main, forced = Stub("Привет Эфир"), Stub("Hola Ether")
    engine, asked = _engine(main, forced)
    assert engine.transcribe(AUDIO) == "Hola Ether"
    assert asked == ["es"]


def test_good_text_never_touches_fallback() -> None:
    main, forced = Stub("Hola Ether"), Stub("x")
    engine, asked = _engine(main, forced)
    assert engine.transcribe(AUDIO) == "Hola Ether"
    assert asked == [] and forced.calls == 0


def test_still_foreign_after_retry_is_dropped() -> None:
    engine, _ = _engine(Stub("Привет"), Stub("Привет"))
    assert engine.transcribe(AUDIO) == ""


def test_fallback_load_failure_drops_text_and_is_not_retried() -> None:
    def boom(_lang: str) -> Stub:
        raise RuntimeError("no model")

    engine = Engine("phonon", factory=lambda _m: Stub("Привет"), fallback_factory=boom)
    engine.load()
    assert engine.transcribe(AUDIO) == ""
    assert engine.transcribe(AUDIO) == ""
