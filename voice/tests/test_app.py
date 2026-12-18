import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from fakes import FakeEngine, read_pcm, write_synthetic_wav
from voicetalk_voice.app import Settings, create_app

GLOSSARY_PATH = Path(__file__).resolve().parents[1] / "glossary.toml"
CHUNK_MS = 20


def _settings() -> Settings:
    return Settings(glossary_path=GLOSSARY_PATH, llm_url=None)


@pytest.fixture
def wav(tmp_path: Path) -> Path:
    return write_synthetic_wav(tmp_path / "synthetic.wav")


def _stream(ws, pcm: bytes, chunk_bytes: int) -> None:
    for offset in range(0, len(pcm), chunk_bytes):
        ws.send_bytes(pcm[offset : offset + chunk_bytes])


def _collect(ws, n: int) -> list[dict]:
    return [ws.receive_json() for _ in range(n)]


def test_health_reports_loading_then_ready() -> None:
    engine = FakeEngine(ready=False)
    app = create_app(_settings(), engine=engine)
    with TestClient(app) as client:
        idle = {
            "ok": True,
            "model": "phonon",
            "pending": None,
            "error": None,
            "tts": "disabled",
        }
        assert client.get("/health").json() == {**idle, "stt": "loading"}
        engine.gate.set()
        deadline = time.monotonic() + 5
        body = client.get("/health").json()
        while body["stt"] != "ready" and time.monotonic() < deadline:
            time.sleep(0.02)
            body = client.get("/health").json()
        assert body == {**idle, "stt": "ready"}


def test_stt_models_lists_catalog() -> None:
    app = create_app(_settings(), engine=FakeEngine())
    with TestClient(app) as client:
        body = client.get("/stt/models").json()
    assert body["current"] == "phonon"
    assert [m["id"] for m in body["models"]] == ["phonon", "canary", "fluid"]
    canary = next(m for m in body["models"] if m["id"] == "canary")
    assert canary["forced_language"] is True


def test_stt_model_switches_in_background() -> None:
    engine = FakeEngine()
    app = create_app(_settings(), engine=engine)
    with TestClient(app) as client:
        assert engine.wait_ready(5)
        res = client.post("/stt/model", json={"id": "canary"})
        assert res.status_code == 202
        deadline = time.monotonic() + 5
        while engine.model != "canary" and time.monotonic() < deadline:
            time.sleep(0.02)
        assert engine.switched == ["canary"]
        assert client.get("/health").json()["model"] == "canary"


def test_stt_model_rejects_unknown_and_skips_current() -> None:
    engine = FakeEngine()
    app = create_app(_settings(), engine=engine)
    with TestClient(app) as client:
        assert engine.wait_ready(5)
        assert client.post("/stt/model", json={"id": "whisper"}).status_code == 422
        assert client.post("/stt/model", json={"id": "phonon"}).status_code == 202
        time.sleep(0.05)
    assert engine.switched == []


def test_ws_segments_and_finals(wav: Path) -> None:
    engine = FakeEngine(text="hola VoiceTalk desde cartecia")
    app = create_app(_settings(), engine=engine)
    pcm = read_pcm(wav)
    with TestClient(app) as client, client.websocket_connect("/stt") as ws:
        _stream(ws, pcm, chunk_bytes=int(16_000 * 2 * CHUNK_MS / 1000))
        events = _collect(ws, 6)

    # Finals are produced by a sequential worker, so their position relative to the
    # next segment's speech_start is not fixed. Check the per-segment contract instead.
    starts = [e for e in events if e["type"] == "speech_start"]
    ends = [e for e in events if e["type"] == "speech_end"]
    finals = [e for e in events if e["type"] == "final"]
    assert len(starts) == len(ends) == len(finals) == 2
    # first burst starts at 1.0 s; the VAD reports it at the frame boundary just before (±32 ms)
    assert abs(starts[0]["t"] - 1.0) < 0.05
    assert ends[0]["t"] > 1.8  # 0.8 s burst + end-of-speech silence
    for i, final in enumerate(finals):
        assert final["t_start"] == starts[i]["t"]
        assert final["t_end"] == ends[i]["t"]
        assert final["raw"] == "hola VoiceTalk desde cartecia"
        assert final["text"] == "hola VoiceTalk desde Cartesia"
        assert isinstance(final["stt_ms"], int) and final["stt_ms"] >= 0
        assert events.index(final) > events.index(ends[i])
    # the engine saw only the two segments' audio, never the silence
    assert len(engine.transcribed_samples) == 2
    assert engine.transcribed_samples[0] >= int(0.8 * 16_000)


def test_ws_partials_are_opt_in_and_come_before_the_final(wav: Path) -> None:
    settings = Settings(glossary_path=GLOSSARY_PATH, llm_url=None, partial_every_s=0.0)
    pcm = read_pcm(wav)
    chunk = int(16_000 * 2 * CHUNK_MS / 1000)

    app = create_app(settings, engine=FakeEngine(text="hola VoiceTalk desde cartecia"))
    with TestClient(app) as client, client.websocket_connect("/stt") as ws:
        _stream(ws, pcm, chunk_bytes=chunk)
        events = _collect(ws, 6)
    assert not [e for e in events if e["type"] == "partial"]

    app = create_app(settings, engine=FakeEngine(text="hola VoiceTalk desde cartecia"))
    with TestClient(app) as client, client.websocket_connect("/stt?partials=1") as ws:
        _stream(ws, pcm, chunk_bytes=chunk)
        seen: list[dict] = []
        while len([e for e in seen if e["type"] == "final"]) < 2:
            seen.append(ws.receive_json())
    partials = [e for e in seen if e["type"] == "partial"]
    assert partials, "a journal link gets interim text while the person speaks"
    # Interim text goes through the glossary like the final does.
    assert all(p["text"] == "hola VoiceTalk desde Cartesia" for p in partials)
    first_final = next(i for i, e in enumerate(seen) if e["type"] == "final")
    assert any(i < first_final for i, e in enumerate(seen) if e["type"] == "partial")


@pytest.mark.parametrize("chunk_bytes", [333, 640, 4096])
def test_ws_accepts_arbitrary_frame_sizes(wav: Path, chunk_bytes: int) -> None:
    app = create_app(_settings(), engine=FakeEngine())
    pcm = read_pcm(wav)
    with TestClient(app) as client, client.websocket_connect("/stt") as ws:
        _stream(ws, pcm, chunk_bytes=chunk_bytes)
        events = _collect(ws, 6)
    assert [e["type"] for e in events].count("final") == 2


def test_ws_not_ready_sends_error_and_closes() -> None:
    app = create_app(_settings(), engine=FakeEngine(ready=False))
    with TestClient(app) as client:
        with client.websocket_connect("/stt") as ws:
            event = ws.receive_json()
            assert event["type"] == "error"
            assert "loading" in event["message"]
            with pytest.raises(WebSocketDisconnect):
                ws.receive_json()


def test_ws_allows_concurrent_connections_up_to_the_limit(wav: Path) -> None:
    """Call capture opens two links (remote + mic) next to a possible voice call."""
    app = create_app(_settings(), engine=FakeEngine(text="hola"))
    pcm = read_pcm(wav)
    chunk = int(16_000 * 2 * CHUNK_MS / 1000)
    with TestClient(app) as client:
        with (
            client.websocket_connect("/stt") as a,
            client.websocket_connect("/stt") as b,
        ):
            # Each connection keeps its own segmenter: both see both bursts.
            _stream(a, pcm, chunk_bytes=chunk)
            _stream(b, pcm, chunk_bytes=chunk)
            for ws in (a, b):
                events = _collect(ws, 6)
                assert len([e for e in events if e["type"] == "final"]) == 2


def test_ws_connection_over_the_limit_is_refused() -> None:
    settings = Settings(glossary_path=GLOSSARY_PATH, llm_url=None, max_clients=2)
    app = create_app(settings, engine=FakeEngine())
    with TestClient(app) as client:
        with client.websocket_connect("/stt"), client.websocket_connect("/stt"):
            with pytest.raises(WebSocketDisconnect) as refused:
                with client.websocket_connect("/stt") as extra:
                    extra.receive_json()
            assert refused.value.code == 1013


def test_ws_slot_is_freed_when_a_connection_closes() -> None:
    settings = Settings(glossary_path=GLOSSARY_PATH, llm_url=None, max_clients=1)
    app = create_app(settings, engine=FakeEngine())
    with TestClient(app) as client:
        for _ in range(3):
            with client.websocket_connect("/stt"):
                pass


def test_put_glossary_adds_user_terms_and_hotwords() -> None:
    engine = FakeEngine(text="hola heater desde cartecia")
    app = create_app(_settings(), engine=engine)
    with TestClient(app) as client:
        reply = client.put(
            "/glossary",
            json={
                "terms": [{"term": "Zorbax", "misheard": ["sorvacs"]}, {"term": "  "}]
            },
        )
        assert reply.status_code == 200
        assert reply.json() == {"terms": 1}
    assert engine.hotwords[0] == "Zorbax"
    assert len(engine.hotwords) <= 25
