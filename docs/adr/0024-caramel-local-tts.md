# 0024: Local Caramel-2 TTS (Caramel provider)

Status: accepted

## Context

ADR 0013 left a `local` TTS provider as a seam: one more adapter in `registry.ts`, one entry in
`TTS_CATALOG`, one enum value. The evaluated candidates were rejected (non-commercial licence, no
Windows server). Caramel-2 (`naklecha/caramel-2`, Apache-2.0) is a 1.1B text-to-speech model that runs on
consumer hardware, but upstream ships MLX code for Apple Silicon only. We ported the inference path to
PyTorch CUDA, which runs on this project's target GPU (RTX 5070, 12 GB) next to STT.

The model is English-only with two voices (`caramel-2-female`, `caramel-2-male`).

## Decision

### Runtime: model in the voice sidecar

The voice sidecar (`voice/`, Python) owns the model; core never loads weights.

- `voice/src/voicetalk_voice/caramel_engine.py`: vendored PyTorch inference (same architecture and
  Hugging Face safetensors as upstream, no weight conversion). `caramel_tts.py` wraps it.
- `Settings.caramel_dir` comes from `VT_CARAMEL_DIR`, the folder with `model.safetensors`,
  `vocoder.safetensors`, `voices.safetensors`, `config.json` and `tokenizer.json`. Unset disables local
  TTS: `POST /tts` answers 503 and the engine is never imported.
- The loader starts a background thread in lifespan, imports torch inside that thread and reports
  `tts` in `GET /health` (`disabled` | `loading` | `ready` | `error`). A request that arrives while the
  model is loading waits up to 25 s for it.
- `POST /tts` takes `{ text, voice }` and streams `application/octet-stream` `pcm_s16le` mono 24 kHz, the
  sample rate of every VoiceTalk TTS provider. Text is capped at 2000 chars; unknown voices are 422.
- Caramel streams 48 kHz float32 in 320 ms chunks. A streaming windowed-sinc FIR low-pass + 2:1
  decimation with per-chunk FIR state and phase converts to 24 kHz without clicks at chunk boundaries.
  Raw output is quiet (peak ~0.5, RMS ~0.03), so a fixed +5.5 dB gain with a soft knee above 0.8 keeps it
  in line with cloud voices without hard clipping. Upstream's offline mastering/loudness pipeline is
  not applied while streaming.
- One synthesis at a time (a threading lock spans the stream); core sends sentences sequentially and a
  barge-in closes the response, which sets a stop flag checked before every chunk. The GPU is shared
  with STT.

### Core adapter

- `core/src/tts/caramel-local.ts` (`CaramelLocalTts`): `fetch` streaming `POST /tts` on the voice sidecar,
  port from `VT_VOICE_PORT` (default 8765). Same contract as every provider: abort cancels the reader
  and yields nothing afterwards, errors carry no key. No API key exists: the catalog entry has
  `keyEnv: ''` and `ttsKeysFromEnv` skips keyless providers.
- `catalog.ts`: provider `caramel`, name "Caramel (local)", default voice `caramel-2-female`, an English
  `previewText` (the model speaks no Spanish). `prefs/schema.ts`, GraphQL enums/objects/inputs and the
  webview types add `caramel` next to `cartesia` and `xai`, so switching back keeps each voice.
- `live.ts`: when the selected provider has no `keyEnv` it is considered configured (`'local'` cache key),
  with no "missing key" refusal. `preview.ts`: local providers need no key, use `previewText`, and the
  preview timeout is 30 s so the first local click fits.
- `ttsProviders` reports local rows as `configured: true` with `keyEnv: ''`; the voice card says
  "Local, sin clave" and the Escuchar button is enabled without keys.

## Consequences

- Selecting Caramel in Preferencias > Asistente > Voz makes the next utterance, call and Discord answer
  use the local model; preview works with no cloud key. The `VT_CARAMEL_DIR` set in `.env.local` is
  inherited by the voice sidecar from `bun dev` / Tauri like every other `VT_*` variable.
- Measured on the RTX 5070: cold sidecar startup ~7 s for the model; a 4.3 s preview sentence takes
  ~8.5 s end-to-end through GraphQL, and the raw sidecar stream is ~2x slower than real time for short
  utterances. It is not a low-latency replacement for cloud TTS; acceptable for previews and short
  replies.
- English only: the call assistant persona writes Spanish, so Caramel reads Spanish replies with English
  phonetics. Fine for trying the model; not the default voice (`cartesia` stays the default).
- Weights are not downloaded by the app; point `VT_CARAMEL_DIR` at a Hugging Face download of
  `naklecha/caramel-2` (see `voice/README.md`). The upstream `web.py` Gradio UI and offline mastering
  tools are not ported.
