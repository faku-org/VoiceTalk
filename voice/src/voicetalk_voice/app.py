"""FastAPI app: GET /health, the STT model endpoints and WS /stt (see docs/adr/0002-audio-websocket.md).

STT model (ADR 0011)
- GET  /stt/models -> {"current":id,"pending":id|null,"models":[{id,name,repo,device,forced_language}]}
- POST /stt/model {"id":str} -> 202; loads it in the background, the current model keeps serving
  until the new one is ready. /health reports progress (`model`, `pending`, `error`).

WS /stt protocol (`/stt?partials=1` also asks for `partial` events)
- client -> server: binary frames, pcm_s16le mono 16 kHz, any frame size.
- server -> client (JSON text):
  - {"type":"speech_start","t":sec}
  - {"type":"partial","text":str}   (about every 0.6 s while speaking: the speech so far; the final replaces it)
  - {"type":"speech_end","t":sec}
  - {"type":"final","text":str,"raw":str,"t_start":sec,"t_end":sec,"stt_ms":int}
  - {"type":"error","message":str}   (ASR failure or model not loaded; connection stays open)
- one connection at a time; a second one is closed with 1013 (try again later).
"""

from __future__ import annotations

import asyncio
import logging
import os
import threading
import time
from collections.abc import AsyncIterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .audio import normalize_level
from .caramel_tts import (
    DEFAULT_VOICE,
    LOAD_WAIT_S,
    MAX_TEXT_CHARS,
    VOICE_IDS,
    CaramelTts,
)
from .language import DEFAULT_LANGUAGES, parse_languages
from .backends import CATALOG, MAX_HOTWORDS, create_backend, resolve_model_id
from .glossary import Glossary
from .llm import LlmCorrector
from .segmenter import Detector, Segmenter, SpeechEnd, SpeechStart
from .spacing import has_glued_words

PARTIAL_EVERY_S = 0.6  # default for `Settings.partial_every_s`: how often the text of the speech so far is refreshed
PARTIAL_MAX_SAMPLES = (
    20 * 16_000
)  # past 20 s of one breath the interim text stops; the final still comes

log = logging.getLogger(__name__)

DEFAULT_GLOSSARY = Path(__file__).resolve().parents[2] / "glossary.toml"
TRY_AGAIN_LATER = 1013
DEFAULT_MAX_CLIENTS = 8


@dataclass(frozen=True)
class Settings:
    glossary_path: Path = DEFAULT_GLOSSARY
    llm_url: str | None = None  # VT_LLM_URL, OpenAI-compatible base incl. /v1
    llm_model: str = "local"  # VT_LLM_MODEL
    # VT_STT_MAX_CLIENTS: concurrent /stt links. The mic call uses one; a Discord session opens one per speaker.
    # Each link has its own VAD state; transcription stays serialized on one ASR worker.
    max_clients: int = DEFAULT_MAX_CLIENTS
    # VT_STT_MODEL: model loaded at start (phonon | canary | fluid). Core switches it from preferences.
    stt_model: str = "phonon"
    # VT_STT_LANGUAGES: languages the speaker uses ("es,en"). Text in another script is re-decoded forced.
    languages: tuple[str, ...] = DEFAULT_LANGUAGES
    # Seconds between interim texts on links that ask for them (`/stt?partials=1`); a journal does.
    partial_every_s: float = PARTIAL_EVERY_S
    # VT_CARAMEL_DIR: folder with the Caramel-2 weights (model.safetensors, vocoder, voices, tokenizer, config).
    # Unset disables local TTS: POST /tts answers 503 and the model is never loaded.
    caramel_dir: Path | None = None

    @classmethod
    def from_env(cls, glossary_path: Path | None = None) -> Settings:
        caramel = os.environ.get("VT_CARAMEL_DIR", "").strip()
        return cls(
            glossary_path=glossary_path
            or Path(os.environ.get("VT_GLOSSARY", DEFAULT_GLOSSARY)),
            llm_url=os.environ.get("VT_LLM_URL") or None,
            llm_model=os.environ.get("VT_LLM_MODEL", "local"),
            max_clients=_max_clients(os.environ.get("VT_STT_MAX_CLIENTS")),
            stt_model=resolve_model_id(os.environ.get("VT_STT_MODEL")),
            languages=parse_languages(os.environ.get("VT_STT_LANGUAGES")),
            caramel_dir=Path(caramel) if caramel else None,
        )


def _max_clients(raw: str | None) -> int:
    try:
        value = int(raw) if raw else DEFAULT_MAX_CLIENTS
    except ValueError:
        return DEFAULT_MAX_CLIENTS
    return value if value >= 1 else DEFAULT_MAX_CLIENTS


class EngineLike(Protocol):
    status: str
    error: str | None
    model: str
    pending: str | None

    def load(self) -> None: ...
    def switch(self, model_id: str) -> None: ...
    def wait_ready(self, timeout: float | None = None) -> bool: ...
    def transcribe(self, audio: Any) -> str: ...
    def new_detector(self) -> Detector: ...


class ModelChoice(BaseModel):
    id: str


class TtsRequest(BaseModel):
    text: str
    voice: str = DEFAULT_VOICE


MAX_VOCABULARY = 100


class VocabularyTerm(BaseModel):
    term: str
    misheard: list[str] = []


class Vocabulary(BaseModel):
    terms: list[VocabularyTerm]


def create_app(
    settings: Settings | None = None,
    engine: EngineLike | None = None,
    tts: Any | None = None,
) -> FastAPI:
    if settings is None:
        settings = Settings.from_env()
    if tts is None and settings.caramel_dir is not None:
        # Local Caramel-2 TTS (ADR 0024). Its start() imports torch inside a background thread.
        tts = CaramelTts(settings.caramel_dir)
    base_glossary = Glossary.from_toml(settings.glossary_path)
    glossary_terms = sorted(
        {entry.canonical for entry in base_glossary.entries.values()}
    )
    # The user's own vocabulary (PUT /glossary) is layered on the file's terms and swapped in whole.
    active: dict[str, Any] = {
        "glossary": base_glossary,
        "hotwords": glossary_terms[:MAX_HOTWORDS],
    }
    if engine is None:
        from .engine import Engine

        # Glossary terms double as hotwords for backends that support them (Phonon).
        engine = Engine(
            settings.stt_model,
            factory=lambda model_id: create_backend(model_id, active["hotwords"]),
            languages=settings.languages,
        )
    llm = (
        LlmCorrector(settings.llm_url, model=settings.llm_model, terms=glossary_terms)
        if settings.llm_url
        else None
    )
    asr_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="asr")
    clients = 0

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        threading.Thread(target=engine.load, name="stt-load", daemon=True).start()
        if tts is not None:
            start_tts = getattr(tts, "start", None)
            if start_tts is not None:
                start_tts()
        yield
        if llm is not None:
            await llm.aclose()
        asr_pool.shutdown(wait=False, cancel_futures=True)

    app = FastAPI(title="voicetalk-voice", lifespan=lifespan)

    @app.get("/health")
    async def health() -> dict[str, Any]:
        return {
            "ok": True,
            "stt": engine.status,
            "model": engine.model,
            "pending": engine.pending,
            "error": engine.error,
            "tts": tts.status if tts is not None else "disabled",
        }

    @app.post("/tts")
    async def tts_speak(body: TtsRequest) -> StreamingResponse:
        """Synthesize text locally. Streams pcm_s16le mono 24 kHz (raw body). See docs/adr/0024-caramel-local-tts.md."""
        text = body.text.strip()
        if not text:
            raise HTTPException(status_code=422, detail="text is empty")
        if len(text) > MAX_TEXT_CHARS:
            raise HTTPException(
                status_code=422, detail=f"text too long (max {MAX_TEXT_CHARS} chars)"
            )
        voice = body.voice.strip() or DEFAULT_VOICE
        if voice not in VOICE_IDS:
            raise HTTPException(status_code=422, detail=f"unknown voice {voice!r}")
        if tts is None:
            raise HTTPException(status_code=503, detail="local tts disabled")
        if getattr(tts, "status", None) == "loading":
            wait = getattr(tts, "wait_ready", None)
            if wait is not None:
                await asyncio.to_thread(wait, LOAD_WAIT_S)
        status = getattr(tts, "status", None)
        if status != "ready":
            error = getattr(tts, "error", None)
            raise HTTPException(
                status_code=503,
                detail=f"tts {status}" + (f": {error}" if error else ""),
            )

        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[Any] = asyncio.Queue()
        stop = threading.Event()
        done = object()

        def produce() -> None:
            try:
                for chunk in tts.stream(text, voice, stop):
                    if stop.is_set():
                        break
                    loop.call_soon_threadsafe(queue.put_nowait, chunk)
            except Exception:
                log.exception("local tts failed")
            finally:
                loop.call_soon_threadsafe(queue.put_nowait, done)

        threading.Thread(target=produce, name="tts-stream", daemon=True).start()

        async def body_iter() -> AsyncIterator[bytes]:
            try:
                while True:
                    item = await queue.get()
                    if item is done:
                        break
                    yield item
            finally:
                # Client went away (barge-in): let the producer drop the rest after its current chunk.
                stop.set()

        return StreamingResponse(
            body_iter(),
            media_type="application/octet-stream",
            headers={"Cache-Control": "no-store"},
        )

    @app.put("/glossary")
    async def put_glossary(body: Vocabulary) -> dict[str, Any]:
        """Replace the user's own vocabulary. Their terms come first, so they win a clash and the hotword slots."""
        terms = [t for t in body.terms if t.term.strip()][:MAX_VOCABULARY]
        active["glossary"] = base_glossary.with_terms(
            [
                (t.term.strip(), [m.strip() for m in t.misheard if m.strip()])
                for t in terms
            ]
        )
        own = [t.term.strip() for t in terms]
        active["hotwords"] = list(dict.fromkeys(own + glossary_terms))[:MAX_HOTWORDS]
        apply = getattr(engine, "set_hotwords", None)
        if apply is not None:
            apply(active["hotwords"])
        return {"terms": len(terms)}

    @app.get("/stt/models")
    async def stt_models() -> dict[str, Any]:
        return {
            "current": engine.model,
            "pending": engine.pending,
            "models": [vars(m) for m in CATALOG.values()],
        }

    @app.post("/stt/model", status_code=202)
    async def stt_model(body: ModelChoice) -> dict[str, Any]:
        if body.id not in CATALOG:
            raise HTTPException(
                status_code=422, detail=f"unknown stt model {body.id!r}"
            )
        if body.id != engine.model or engine.status != "ready":
            threading.Thread(
                target=engine.switch, args=(body.id,), name="stt-switch", daemon=True
            ).start()
        return {
            "current": engine.model,
            "pending": body.id if body.id != engine.model else None,
        }

    @app.websocket("/stt")
    async def stt_socket(ws: WebSocket) -> None:
        nonlocal clients
        if clients >= settings.max_clients:
            await ws.close(code=TRY_AGAIN_LATER)
            return
        if engine.status != "ready":
            # VAD is not loaded yet: refuse instead of queueing audio. Client retries after /health says ready.
            await ws.accept()
            await ws.send_json(
                {"type": "error", "message": f"stt not ready: {engine.status}"}
            )
            await ws.close(code=TRY_AGAIN_LATER)
            return
        clients += 1
        await ws.accept()

        out: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        segments: asyncio.Queue[SpeechEnd] = asyncio.Queue()
        segmenter = Segmenter(engine.new_detector())
        loop = asyncio.get_running_loop()

        async def transcribe_one(segment: SpeechEnd) -> None:
            started = time.perf_counter()
            try:
                # A quiet voice is brought up first: the models guess on whispers.
                raw = await loop.run_in_executor(
                    asr_pool, engine.transcribe, normalize_level(segment.audio)
                )
            except Exception as exc:
                log.exception("transcription failed")
                out.put_nowait(
                    {
                        "type": "error",
                        "message": f"transcription failed: {type(exc).__name__}",
                    }
                )
                return
            stt_ms = int((time.perf_counter() - started) * 1000)
            text = active["glossary"].correct(raw)
            if llm is not None:
                # Fast speech can come back glued ("estoyprobando..."): ask for the spaces back first.
                if has_glued_words(text):
                    text = await llm.respace(text)
                text = await llm.correct(text)
            out.put_nowait(
                {
                    "type": "final",
                    "text": text,
                    "raw": raw,
                    "t_start": round(segment.t_start, 3),
                    "t_end": round(segment.t_end, 3),
                    "stt_ms": stt_ms,
                }
            )

        wants_partials = ws.query_params.get("partials") == "1"
        partial_busy = False
        last_partial = 0.0
        interim_tasks: set[asyncio.Task[None]] = set()

        async def interim() -> None:
            """Text of the speech so far, while the person is still talking. Cheap path: no LLM, never delays a final."""
            nonlocal partial_busy, last_partial
            audio = segmenter.current_audio()
            if audio is None or len(audio) > PARTIAL_MAX_SAMPLES:
                return
            partial_busy = True
            try:
                raw = await loop.run_in_executor(
                    asr_pool, engine.transcribe, normalize_level(audio)
                )
                # The segment may have ended while this ran: the final is the truth then.
                if segmenter.in_speech and raw.strip():
                    out.put_nowait(
                        {"type": "partial", "text": active["glossary"].correct(raw)}
                    )
            except Exception:
                log.debug("interim transcription failed", exc_info=True)
            finally:
                partial_busy = False
                last_partial = time.perf_counter()

        async def sender() -> None:
            while True:
                await ws.send_json(await out.get())

        async def worker() -> None:
            # Sequential on purpose: finals arrive in speech order, and the GPU runs one job at a time.
            while True:
                await transcribe_one(await segments.get())

        send_task = asyncio.create_task(sender())
        work_task = asyncio.create_task(worker())
        try:
            while True:
                message = await ws.receive()
                if message["type"] == "websocket.disconnect":
                    break
                data = message.get("bytes")
                if not data:
                    continue
                for event in segmenter.push(data):
                    if isinstance(event, SpeechStart):
                        out.put_nowait({"type": "speech_start", "t": round(event.t, 3)})
                    else:
                        out.put_nowait(
                            {"type": "speech_end", "t": round(event.t_end, 3)}
                        )
                        segments.put_nowait(event)
                if (
                    wants_partials
                    and segmenter.in_speech
                    and not partial_busy
                    and segments.empty()
                    and time.perf_counter() - last_partial >= settings.partial_every_s
                ):
                    task = asyncio.create_task(interim())
                    interim_tasks.add(task)
                    task.add_done_callback(interim_tasks.discard)
        except WebSocketDisconnect:
            pass
        finally:
            clients -= 1
            send_task.cancel()
            work_task.cancel()

    return app
