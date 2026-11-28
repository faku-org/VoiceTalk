# ADR 0021: Live journal text, summary visuals, session composer and settings tools

- Status: accepted (`core/src/{call,chat,llm,notes,prefs}`, `src-tauri/src/{sidecar,capture}`, `src/features/{journal,chat,capture,preferences}`, `voice/src/voicetalk_voice`)
- Date: 2026-11-28
- Builds on: ADR 0020 (journal review), ADR 0018 (journal mode), ADR 0019 (key store), ADR 0008 (sessions and notes).
- Batch: [fixes-2026-11-28-v0.23.0](../fixes-2026-11-28-v0.23.0/README.md)

## Decision

### Words as they are detected

- The voice sidecar can stream interim text: `WS /stt?partials=1` (opt-in, default unchanged). The core STT client relays it as
  a `partial` frame on `WS /call`; the webview shows it in the open line and replaces it when the final text arrives.
- Marking works on a stretch of words, not only a whole line: `utterances.highlights` (migration `0006_highlights.sql`) is a
  JSON array of the marked snippets, found in the line by their words so a correction elsewhere in it does not lose them.
  Correcting also works on a selection.

### Summary visuals (migration `0007_summary_visuals.sql`)

The summary may carry up to three visual blocks from a closed catalog: `chart` (bar, line, pie), `stats`, `flow`. The model
returns data, never UI code. Core validates each block with zod and drops the invalid ones individually; the webview
validates again before drawing (inline SVG/DOM, no Mermaid, no code execution). Stored in `summaries.visuals`. Topics get
icons by accent-folded keyword rules (`topicIcons.ts`).

### Session composer

Fixed height (80 px) with the text kept at the bottom; `@` offers other sessions (the current one is excluded); files and
folders attach as chips; `<path>` in the text attaches that file or folder. Core resolves attachments with limits in
`core/src/chat/attachments.ts`. A dictation button records and sends audio to the voice sidecar `/stt`.

### Settings tools

- `testBrain(brain, prompt, persona, llmUrl)`: runs one prompt through the same provider wrapper a call uses (style and
  custom instructions included) with a 30 s timeout. A provider that cannot run (missing key or address) is reported, never
  swapped for the local one. Errors are scrubbed of keys. The UI offers a connection test and a side-by-side style
  comparison with "Usar este estilo".
- `sidecar_restart(target: core | voice | all)`: Tauri command. Ports stay the same so the webview keeps its core URL; a
  generation counter per slot stops the old watcher from marking the new run down; the process tree is killed with
  `taskkill /T /F`. Async so the UI thread is not blocked.
- Brand logos are inline SVG marks (`brandMarks.ts`); form fields have a maximum width.

### Capture icons

`capture_app_icon(pid)` (Windows only) reads the exe's shell icon and returns a PNG data URL (`src-tauri/src/capture/icon.rs`).
The webview caches one lookup per app name and falls back to the generic window glyph.

## Consequences

- Both migrations are append-only.
- Interim text is opt-in on the wire, so existing clients are unaffected.
- The visual catalog is the extension point: a new kind needs a schema entry in core and a renderer in the webview.
- Restart, icons and dictation need the desktop app or a microphone; the batch doc marks what was only checked with mocks.
