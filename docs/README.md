# VoiceTalk docs

Voice companion desktop app (Tauri): voice chat with a cloud TTS and local STT, notes (internal for the model, external for the user), context from personal folders and a read-only Code Mode.

## Layout

- `src-tauri/`: Tauri v2 shell. Spawns and health-checks the two sidecars, kills them on exit. Updater, dialog and process plugins. Icons in `src-tauri/icons/`.
- `.github/workflows/`: `checks.yml` and `format.yml` on PRs, `release.yml` on `v*` tags.
- `src/`: React webview: app shell, onboarding, preferences (`src/app`, `src/features/*`), call screen in `src/features/call`, the shared voice and text timeline (`TranscriptTurn`, composer, selection toolbar) in `src/features/chat`, mic and playback in `src/audio`.
- `core/`: Bun sidecar (Elysia + GraphQL Yoga/Pothos). Call loop over `WS /call`, LLM brain, Cartesia TTS, SQLite storage, folder ingest/RAG, read-only Code Mode, preferences, optional Discord bot (`core/src/discord`), text chat and model ops (`core/src/chat`).
- `voice/`: Python sidecar (uv, FastAPI). Silero VAD + selectable STT (Phonon-2.5 default, Canary, Fluid Speech Pro) over `WS /stt` (several links: the mic call plus one per Discord speaker), glossary post-correction.

Dev: `bun run tauri:dev`. Each sidecar also runs alone: `bun core/src/index.ts`, `uv run --project voice voicetalk-voice --port <N>`.

Setup, environment variables, icons, signing key, GitHub secrets and releases: [root README](../README.md). Voice sidecar protocol: [voice/README.md](../voice/README.md).

## Design

- [DESIGN.md](../DESIGN.md): design system (tokens, type, layout, Ether, privacy, component catalog, design decisions). Tokens in `src/index.css` + `src/styles/tokens.css`; fonts bundled via `@fontsource`.
- [Design brief](design/brief.md): what the app is, screens, Ether, tokens, open questions. Input for the design system.

## ADRs

- [0001: Processes and sidecars](adr/0001-processes-and-sidecars.md)
- [0002: Audio WebSocket outside GraphQL](adr/0002-audio-websocket.md)
- [0003: Voice stack and the LFM text side](adr/0003-voice-stack.md): Phase 0 spike, latency numbers, model choices.
- [0004: Cartesia cloud TTS](adr/0004-cartesia-cloud-tts.md)
- [0005: Turn-based call loop](adr/0005-call-loop.md): `WS /call`, LLM brain, barge-in, latency breakdown.
- [0006: Storage, ingest/RAG and read-only Code Mode](adr/0006-storage-ingest-codemode.md)
- [0007: App shell, preferences in core, OTA updates](adr/0007-app-shell-and-updates.md)
- [0008: Sessions, decision model and notes](adr/0008-notes.md)
- [0009: Call capture](adr/0009-call-capture.md): per-process WASAPI loopback in Rust, `WS /capture`, consent.
- [0010: Discord voice channels](adr/0010-discord.md): bot library, DAVE, per-user STT, talking gate, transparency.
- [0011: User-selectable models](adr/0011-model-selection.md): Phonon-2.5 default STT, Canary/Fluid options, prefs applied to the runtime.
- [0012: Brain presets](adr/0012-brain-presets.md): providers, thinking effort per provider, styles, custom system prompt, `brain` migration.
- [0013: TTS providers](adr/0013-tts-providers.md): Cartesia and xAI adapters, voice picker with preview, `tts` prefs and migration, local TTS verdict.
- [0014: Native microphone with echo cancellation](adr/0014-mic-aec.md): WASAPI mic + loopback reference, AEC3, RNNoise, `WS /call/mic`, opt-in.
- [0015: One timeline for voice and text turns](adr/0015-one-timeline.md): text chat on the call brain inside the call view and each session (no tab), session threads, reply and follow-up from a selection, model ops as text directives, correction overlay, forks, SSE.
- [0016: Call detection](adr/0016-call-detection.md): microphone holder from the consent store, pure state machine, prompt, rules per platform.
- [0018: Journal mode](adr/0018-journal-mode.md): mic to transcript with no reply and no audio, `?mode=journal` on `WS /call`, source `journal`, summary at the end, mode picker and Sesiones filter.

- [0017: Hermes Agent](adr/0017-hermes-agent.md): Ether's hands. `voicetalk` profile (`bun run agent:profile`), OpenRouter or local model, privacy and data policy, `smart` approvals (Hermes' dangerous-command filter plus a cheap guardian model), Runs API client in core, `act` op, approval timeline, Tauri-managed gateway, real smoke results.
- [0019: Key store and UI-local settings](adr/0019-key-store.md): every key in one place (`secrets.json` in core, applied to the env, never sent to the webview), import from `.env` or the system, provider choice beside the key; sidebar, shortcuts and accent as installation-local settings.

- [0020: Journal review, library, search, links and own vocabulary](adr/0020-journal-review.md): phonetic glossary and user vocabulary pushed to the voice sidecar, respacing and level normalization, corrected and marked lines (migration 0005), `session` frame on `WS /call`, Diarios view, literal and semantic search, manual and automatic links.

- [0021: Live journal text, summary visuals, session composer and settings tools](adr/0021-journal-live-text-visuals-and-tools.md): interim text (`?partials=1`), highlights over a selection (migration 0006), closed catalog of summary visuals (migration 0007), fixed composer with `@` and attachments, brain probe, service restart, Windows app icons.

- [0022: Sidecar lifetime](adr/0022-sidecar-lifetime.md): Job Object per run with kill-on-close and a pid registry reaped at startup, so no orphan locks the venv launcher (voice exit code 2).
- [0024: Local Caramel-2 TTS](adr/0024-caramel-local-tts.md): PyTorch CUDA port in the voice sidecar (`POST /tts`, `VT_CARAMEL_DIR`), keyless `caramel` provider in core and the voice picker; English-only preview and streaming resampling.

## Fixes batches

- [2026-12-16 (v0.26.0)](fixes-2026-12-16-v0.26.0/README.md): TTS prosody, OpenCode/llama.cpp/vLLM/LM Studio providers, custom API key, decision model selector, HF model downloads, sidebar/accent/background image, process names, Ether orb WebGPU fix.

- [2026-11-28 (v0.24.1)](fixes-2026-11-28-v0.24.1/README.md): open-issue triage (evidence for the v0.23.0 batch), react-doctor debt (prefs retry, fetch status, `usePoll`, parallel core loops).
- [2026-11-28 (v0.24.2)](fixes-2026-11-28-v0.24.2/README.md): voice service exit code 2 (orphan locks the venv launcher), sidecar Job Object and pid registry.
- [2026-11-28 (v0.24.0)](fixes-2026-11-28-v0.24.0/README.md): shared Segmented/Select/Slider/ColorPicker primitives, tablists that hug their content, sliding markers without loading flash, glass settings nav, balanced brand marks, Hermes profile list, API key validation, autosave.
- [2026-11-28 (v0.23.1)](fixes-2026-11-28-v0.23.1/README.md): STT language guard, call 401 (stale key in the provider cache), Call screen aligned with the journal design system.
- [2026-11-28 (v0.23.0)](fixes-2026-11-28-v0.23.0/README.md): live words, correct/mark by selection, structured review with visuals, Ether gaze, capture icons, fixed composer with `@`/attachments/dictation, brand logos, endpoint and style tests, restart services, narrower fields.
- [2026-11-27 (v0.22.0)](fixes-2026-11-27-v0.22.0/README.md): journal dictation fixes (glued words, quiet speech, own vocabulary), journal screen redone (Murmur effect, click to correct), review after recording, Diarios library, search, links.
- [2026-11-27 (v0.21.0)](fixes-2026-11-27-v0.21.0/README.md): central keys, settings sections and full width, frameless window, gradient blur, hideable sidebar, shortcuts, accent theming, journal dictation card.
- [2026-11-14 (v0.10.0)](fixes-2026-11-14-v0.10.0/README.md): Phonon default STT, model selection, prefs applied to the runtime.
- [2026-11-14 (v0.9.1)](fixes-2026-11-14-v0.9.1/README.md): system audio cancellation, `</think>` leak, Ether in the call.
- [2026-11-14 (v0.6.0)](fixes-2026-11-14-v0.6.0/README.md): brain providers, voice providers, chat tab, dashboard, generative UI, CUA. Roadmap: [project 6](https://github.com/orgs/faku-org/projects/6).

## Spikes

- `spikes/cartesia/`: Cartesia Sonic TTS samples (`bun tts.ts <outDir> <voiceId:label>...`, reads `CARTESIA_API_KEY`).
- `spikes/stt/`: local Spanish STT with Fluid Speech Pro (`uv run python stt.py file.wav`).
- `spikes/lfm/`: LFM models behind llama-server: Spanish ASR, decision-model JSON, tool calling (`bun spikes/lfm/bench.ts asr|decide|tools`).
