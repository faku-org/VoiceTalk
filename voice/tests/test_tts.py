import threading

import numpy as np
from fastapi.testclient import TestClient

from fakes import FakeEngine
from voicetalk_voice.app import Settings, create_app
from voicetalk_voice.caramel_tts import Resampler48to24


class FakeTts:
    def __init__(self, status: str = "ready", error: str | None = None) -> None:
        self.status = status
        self.error = error
        self.started = False
        self.waited = False
        self.calls: list[tuple[str, str]] = []
        self.chunks = [b"\x01\x00\x02\x00", b"\x03\x00"]

    def start(self) -> None:
        self.started = True

    def wait_ready(self, timeout: float = 0.0) -> bool:
        self.waited = True
        if self.status == "loading":
            self.status = "ready"
        return True

    def stream(self, text: str, voice: str, stop: threading.Event | None = None):
        self.calls.append((text, voice))
        yield from self.chunks


def _settings(**kwargs) -> Settings:
    return Settings(llm_url=None, **kwargs)


def test_tts_is_disabled_without_caramel_dir() -> None:
    app = create_app(_settings(), engine=FakeEngine())
    with TestClient(app) as client:
        assert client.get("/health").json()["tts"] == "disabled"
        res = client.post("/tts", json={"text": "hola"})
    assert res.status_code == 503
    assert "disabled" in res.json()["detail"]


def test_tts_streams_pcm_and_forwards_voice() -> None:
    fake = FakeTts()
    app = create_app(_settings(), engine=FakeEngine(), tts=fake)
    with TestClient(app) as client:
        assert client.get("/health").json()["tts"] == "ready"
        res = client.post("/tts", json={"text": "  hello  ", "voice": "caramel-2-male"})
    assert fake.started is True
    assert res.status_code == 200
    assert res.headers["content-type"] == "application/octet-stream"
    assert res.content == b"\x01\x00\x02\x00\x03\x00"
    assert fake.calls == [("hello", "caramel-2-male")]


def test_tts_validates_text_and_voice() -> None:
    app = create_app(_settings(), engine=FakeEngine(), tts=FakeTts())
    with TestClient(app) as client:
        empty = client.post("/tts", json={"text": "   "})
        unknown = client.post("/tts", json={"text": "hi", "voice": "nope"})
        too_long = client.post("/tts", json={"text": "x" * 2001})
    assert empty.status_code == 422
    assert unknown.status_code == 422
    assert too_long.status_code == 422


def test_tts_waits_for_loading_model_and_reports_errors() -> None:
    loading = FakeTts(status="loading")
    app = create_app(_settings(), engine=FakeEngine(), tts=loading)
    with TestClient(app) as client:
        res = client.post("/tts", json={"text": "hello"})
    assert loading.waited is True
    assert res.status_code == 200

    broken = FakeTts(status="error", error="weights not found")
    app = create_app(_settings(), engine=FakeEngine(), tts=broken)
    with TestClient(app) as client:
        res = client.post("/tts", json={"text": "hello"})
    assert res.status_code == 503
    assert "weights not found" in res.json()["detail"]


def test_resampler_preserves_signal_and_chunk_boundaries() -> None:
    sr = 48000
    t = np.arange(sr, dtype=np.float32) / sr
    tone = (0.4 * np.sin(2 * np.pi * 440.0 * t)).astype(np.float32)

    whole = Resampler48to24().process(tone)
    split = Resampler48to24()
    parts = []
    pos = 0
    for size in (1, 7, 1000, 3333, 48000, len(tone)):
        if pos >= len(tone):
            break
        parts.append(split.process(tone[pos : pos + size]))
        pos += size
    parts.append(split.process(tone[pos:]))
    assert b"".join(parts) == whole

    audio = np.frombuffer(whole, dtype="<i2").astype(np.float32)
    assert len(audio) == sr // 2
    spectrum = np.abs(np.fft.rfft(audio[:24000] * np.hanning(24000)))
    peak_hz = np.fft.rfftfreq(24000, d=1 / 24000)[int(np.argmax(spectrum))]
    assert abs(peak_hz - 440.0) < 5.0
