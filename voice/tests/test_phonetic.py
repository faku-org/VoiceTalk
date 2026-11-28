from pathlib import Path

import numpy as np
import pytest

from voicetalk_voice.audio import MAX_GAIN, normalize_level, rms
from voicetalk_voice.glossary import Glossary, phonetic_key
from voicetalk_voice.spacing import has_glued_words, is_pure_respacing

GLOSSARY_PATH = Path(__file__).resolve().parents[1] / "glossary.toml"


@pytest.fixture(scope="module")
def glossary() -> Glossary:
    return Glossary.from_toml(GLOSSARY_PATH)


def test_phonetic_key_ignores_spelling() -> None:
    assert phonetic_key("Heater") == phonetic_key("Ether") == "eter"
    assert phonetic_key("Cartecia") == phonetic_key("Cartesia")


@pytest.mark.parametrize(
    ("heard", "expected"),
    [
        ("Hola Heater", "Hola Ether"),
        ("hola heater, bueno", "hola Ether, bueno"),
        ("le pregunté a Éter", "le pregunté a Ether"),
        # a different word that does not sound like the term stays
        ("el hotel está lejos", "el hotel está lejos"),
    ],
)
def test_ether_is_not_heater(glossary: Glossary, heard: str, expected: str) -> None:
    assert glossary.correct(heard) == expected


def test_user_terms_layer_on_the_file(glossary: Glossary) -> None:
    mine = glossary.with_terms([("Faku", ["faco", "fakú"]), ("MindVault", ["mind vault", "maind bolt"])])
    assert mine.correct("hablé con faco de mind vault") == "hablé con Faku de MindVault"
    # the original is untouched, and the file's terms still apply
    assert glossary.correct("hablé con faco") == "hablé con faco"
    assert mine.correct("hola heater") == "hola Ether"


def test_user_term_sounding_alike_applies(glossary: Glossary) -> None:
    mine = glossary.with_terms([("Hermes", [])])
    assert mine.correct("usa ermes para eso") == "usa Hermes para eso"


@pytest.mark.parametrize(
    ("text", "glued"),
    [
        ("Nosé,estoyprobandoavercómofuncionaelsistemaensí.", True),
        ("Hola Ether, estoy probando cómo funciona el sistema.", False),
        ("electroencefalografista", True),
        ("", False),
    ],
)
def test_has_glued_words(text: str, glued: bool) -> None:
    assert has_glued_words(text) is glued


def test_respacing_must_keep_every_letter() -> None:
    glued = "Nosé,estoyprobandoavercómofuncionaelsistemaensí."
    assert is_pure_respacing(glued, "No sé, estoy probando a ver cómo funciona el sistema en sí.")
    assert not is_pure_respacing(glued, "No sé, estoy probando cómo funciona el sistema.")
    assert not is_pure_respacing(glued, "")


def test_quiet_segments_are_brought_up_and_loud_ones_left_alone() -> None:
    t = np.linspace(0, 1, 16_000, dtype=np.float32)
    quiet = (0.01 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
    lifted = normalize_level(quiet)
    assert rms(lifted) > 3 * rms(quiet)
    assert float(np.max(np.abs(lifted))) <= 0.99
    loud = (0.2 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
    assert normalize_level(loud) is loud


def test_room_noise_is_not_amplified() -> None:
    noise = (0.0005 * np.random.default_rng(1).standard_normal(16_000)).astype(np.float32)
    assert normalize_level(noise) is noise


def test_gain_is_capped() -> None:
    faint = np.full(16_000, 0.003, dtype=np.float32)
    assert rms(normalize_level(faint)) <= rms(faint) * MAX_GAIN * 1.01
