# ADR 0022: Sidecar lifetime (Job Object + process registry)

- Status: accepted (`src-tauri/src/{procs,sidecar,hermes,lib}.rs`)
- Date: 2026-11-28
- Builds on: ADR 0001 (processes and sidecars), ADR 0021 (service restart).
- Batch: [fixes-2026-11-28-v0.24.2](../fixes-2026-11-28-v0.24.2/README.md)

## Problem

The voice service reported `terminó con código 2`. Cause: `uv run --project voice voicetalk-voice` re-syncs the
project and replaces `.venv\Scripts\voicetalk-voice.exe`; an orphan of a previous run (a crash, Task Manager, a
`tauri dev` rebuild) still held that file, so `uv` failed with `os error 32` and exit 2. `taskkill /T /F` walks parent
pids, so it never reached grandchildren whose parent (`uv`) was already dead.

## Decision

Two layers so nothing outlives the app, however it ends:

- `Group`: one Windows Job Object per sidecar run with `KILL_ON_JOB_CLOSE`. The child is created suspended, put in the
  job and resumed, so every descendant is inside before it can spawn. Closing the handle (exit, crash, kill) kills the
  whole job; a restart terminates it explicitly.
- `Registry`: pids with creation time in `sidecars.json` (app local data). At startup the shell kills what a previous run
  left behind, only when the creation time still matches (a reused pid is never touched). Core, voice and the shell's
  own Hermes gateway all register.

Off Windows `Group` is inert and callers fall back to `kill_tree`.
