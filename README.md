# VoiceTalk

VoiceTalk is a Windows desktop voice companion. You talk with an agent named Ether, keep notes from those conversations, and give the agent read-only context from folders you choose.

The desktop application is developed on the [`dev`](https://github.com/faku-org/VoiceTalk/tree/dev) branch (`package.json` version `0.26.1`). This default branch holds the public project overview, Phase 0 documentation, and the voice-stack spikes.

## What it does

- **Voice calls.** Turn-based conversation with Ether. Local speech-to-text transcribes you; the selected voice speaks the reply. You can interrupt while Ether is talking.
- **Journal.** Speak without a reply. VoiceTalk keeps the transcript and writes a summary when the session ends.
- **Sessions.** Each call, journal, capture, or Discord session is stored locally with a transcript, a summary, open questions, and topics. Notes the model keeps for itself stay hidden.
- **Folder context.** VoiceTalk indexes Markdown and text files from folders you allow, then answers from that material. Code Mode can read those files and cannot write, spawn processes, or use the network.
- **Call capture.** With your consent, VoiceTalk can transcribe a call already running in another app (Discord, Teams, Zoom, Slack, WhatsApp, or Google Meet) without joining or speaking into it. Capture is off by default.
- **Discord bot.** An optional bot can join a Discord voice channel, transcribe each speaker, and save the session. Spoken replies are off by default. The feature stays hidden until a bot token is set.
- **Text chat.** The same conversation timeline accepts typed turns, including follow-ups from a selected passage.
- **Optional desktop agent.** Ether can hand a request to a local Hermes agent. Steps stay visible, and actions that change the machine wait for approval.

The interface is in Spanish. Ether speaks neutral Spanish.

## How it works

```
Tauri shell (Rust, React webview)
 ├─ core   Bun + Elysia + GraphQL     call loop, voices, sessions, notes,
 │         (127.0.0.1)                folder ingest, Code Mode, preferences
 ├─ voice  Python + uv + FastAPI      Silero VAD and local speech-to-text
 │         (loopback)                 optional local Caramel speech output
 └─ model servers (you run these)     local chat model and embedder,
                                      or a cloud brain you configure
```

Default local models used by `bun dev --local` on `dev`:

- Chat: LFM3-1.7B (`LFM3-1.7B-Q4_K_M.gguf`) behind llama-server
- Embeddings: EmbeddingGemma 2 (`embeddinggemma-2-Q8_0.gguf`)
- Speech-to-text: Phonon-2.5 on CPU (Canary 180M Flash and Fluid Speech Pro are optional)
- Speech output: Cartesia by default (xAI, or local English-only Caramel-2, can be selected)

Brain presets include a local OpenAI-compatible server, llama.cpp, vLLM, LM Studio, Ollama, Claude, OpenAI, xAI Grok, OpenCode Zen, and a custom endpoint.

## Privacy

Speech-to-text runs on the machine. Raw call audio is not written to disk. Sessions, notes, and the folder index stay in local storage.

Audio or text leaves the PC only when a chosen cloud service needs it: Cartesia or xAI for speech output, a cloud brain, or Hermes with a cloud model. API keys stay in the core process and are never sent to the webview. Every recording shows a visible indicator while it is active.

## Requirements

These apply to the application on `dev`:

- Windows 11. Development uses an NVIDIA GPU (RTX 5070, 12 GB). Default speech-to-text runs on CPU; local chat models, Fluid Speech Pro, and Caramel-2 use the GPU.
- [Bun](https://bun.sh) 1.4 or later, [uv](https://docs.astral.sh/uv/), and Rust stable (MSVC) with the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).
- [llama.cpp](https://github.com/ggml-org/llama.cpp) `llama-server` (Vulkan or CUDA), unless you point VoiceTalk at another brain.
- A [Cartesia](https://cartesia.ai) API key for the default voice. Other voice providers need their own key, or local Caramel-2 weights.

## Run the application

Clone the repository and check out `dev`:

```powershell
git clone https://github.com/faku-org/VoiceTalk.git
cd VoiceTalk
git checkout dev
```

Install dependencies:

```powershell
bun install
uv sync --project voice
```

Copy the environment template and fill in the keys you need. Never commit real keys.

```powershell
Copy-Item .env.example .env.local
```

Start the app:

```powershell
bun dev --local   # starts local llama-server processes, then the Tauri app
bun dev           # Tauri app only, with model servers you start yourself
```

`--local` looks for the GGUF files in the Hugging Face cache (or `VT_LLM_GGUF` and `VT_EMBED_GGUF`), reuses a server that already answers `/health`, and stops the servers it started when the app closes. The speech-to-text model downloads on the first run of the voice sidecar.

To start the model servers yourself:

```powershell
llama-server -m <path>\LFM3-1.7B-Q4_K_M.gguf --port 8080 -ngl 99 -c 8192 --jinja
llama-server -m <path>\embeddinggemma-2-Q8_0.gguf --embedding --port 8891 -ngl 99
```

Each sidecar can also run alone: `bun core/src/index.ts` and `uv run --project voice voicetalk-voice --port 8765`. `bun run web:dev` runs only the Vite frontend.

The full variable list is in [`.env.example`](https://github.com/faku-org/VoiceTalk/blob/dev/.env.example) on `dev`. Keys can also be stored later from Preferencias.

## Discord bot

VoiceTalk joins as a bot account only. Do not use a user token.

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications) and copy the application id.
2. On the Bot tab, reset and copy the token. Leave every Privileged Gateway Intent off. VoiceTalk uses `Guilds` and `GuildVoiceStates`.
3. Put `DISCORD_BOT_TOKEN` and `DISCORD_APP_ID` in `.env.local`.
4. Start the app. The Discord view shows an invite link. Join with `/voicetalk join` from a voice channel, or pick the server and channel in the app. Leave with `/voicetalk leave` or the Leave button.

On join, the bot posts in the channel text chat that it is transcribing. If it cannot post, it does not join. Design and limits: [ADR 0010](https://github.com/faku-org/VoiceTalk/blob/dev/docs/adr/0010-discord.md).

## Checks

On `dev`:

```powershell
bun run check
cargo check --manifest-path src-tauri/Cargo.toml
uv run --project voice pytest
```

`bun run check` runs typecheck, oxlint, `oxfmt --check`, and `bun test`. It must be green before every commit.

On this branch, `bun run check` is the same JavaScript gate for the current tree.

## Phase 0 spikes

These spikes live on this branch and record the first voice-stack measurements:

- `spikes/cartesia/`: Cartesia Sonic TTS samples (`bun tts.ts <outDir> <voiceId:label>...`, reads `CARTESIA_API_KEY`).
- `spikes/stt/`: local Spanish STT with Fluid Speech Pro (`uv run python stt.py file.wav`).
- `spikes/lfm/`: LFM models behind llama-server for Spanish ASR, decision JSON, and tool calling (`bun spikes/lfm/bench.ts asr|decide|tools`).

Results and model choices: [ADR 0003](docs/adr/0003-voice-stack.md). Those numbers are smoke tests, not product benchmarks.

## Documentation

- [docs/README.md](docs/README.md) on this branch: Phase 0 index and spikes.
- [docs/README.md on `dev`](https://github.com/faku-org/VoiceTalk/blob/dev/docs/README.md): architecture, ADRs, and later design notes.
- [DESIGN.md](https://github.com/faku-org/VoiceTalk/blob/dev/DESIGN.md) on `dev`: design system.
- [voice/README.md](https://github.com/faku-org/VoiceTalk/blob/dev/voice/README.md) on `dev`: voice sidecar protocol.

## Versioning

The application uses semver in `package.json` (`0.x.y` before v1). Commit subjects follow `<type>(<scope>): <msg> [v<version>]`. Release steps for the signed Windows installer are documented in the [dev README](https://github.com/faku-org/VoiceTalk/blob/dev/README.md).

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE).

The license covers the code in this repository only. Third-party models, weights and dependencies keep their own licenses.
