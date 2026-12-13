# Fixes 2026-11-28 (v0.24.2)

`[ ]` pending · `[~]` partial · `[x]` done (ticked only after checking it).

## Voice service exits with code 2

- [x] Root cause reproduced: orphan `voicetalk-voice.exe` locks the venv launcher, `uv run` fails with `os error 32`, exit 2. After killing the orphan the service starts (uvicorn up, STT ready).
- [x] Job Object per run with `KILL_ON_JOB_CLOSE`, plus a pid registry reaped at startup (ADR 0022). `cargo check` and `cargo test` pass (64 passed).
- [~] Not checked in the packaged desktop app: crash the shell and confirm the next start has no orphan.
