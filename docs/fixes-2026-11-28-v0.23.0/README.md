# Fixes 2026-11-28 (v0.23.0)

Batch from Faku after trying v0.22.0. `[ ]` pending · `[~]` partial · `[x]` done (ticked only after checking it).

## Diario

- [~] Words appear as soon as the model detects them (interim text while speaking), not only when the sentence ends. (#38) Voice `?partials=1` + core relay covered by tests (voice pytest, core `stt-client`); not heard with a live microphone yet.
- [~] Correct and mark by selection, not only by clicking a word: a misheard "Por ahora" needed two separate fixes. Selecting several words corrects them together; marking marks the selection. (#39) Covered by `text.test.ts`; not driven by hand in the real app yet.
- [x] Structured review with icons, and the model able to render visuals (finance notes, charts, diagrams). Faku suggested OpenUI for generated UI and "Pelé" for diagrams. (#40) Done as a closed catalog (chart bar/line/pie, stats, flow) instead of OpenUI/Mermaid, no model-written UI code. "Pelé" read as diagrams (`flow`); to confirm with Faku. Checked in the browser (sections, topic icons, pie/bar/stats).
- [x] Ether follows the cursor with her eyes, and has custom animations (for example when clicked). (#41) Gaze checked in the browser (eyes move toward the cursor); click animation covered by `ether-state.test.ts`.

## Captura

- [~] Processes show the icon they have in Windows. (#42) Rust extractor tested (`cargo test`), UI falls back to the window glyph; real icons need the desktop app.

## Sesiones

- [x] The input changes height with the conversation. It must be fixed, with text aligned to the bottom (Claude Chat, Open WebUI). (#43) Checked: 80 px always, scrolled to the last line.
- [~] Reference sessions with `@` and attach content; a `<path>` adds that folder or file directly. (#44) `@` menu opens (current session excluded by design); attachments and `<path>` covered by core tests (`chat-attachments`). Not driven by hand with several sessions.
- [x] Send button is off-center and its radius does not match the design system. (#45) 36x36 control, centered, design-system radius.
- [~] No dictation button. (#46) Button and `/stt` flow in place; the browser pane blocks the microphone, so it was not recorded end to end.

## Preferencias

- [x] Anything that names another brand (Anthropic, OpenAI, DeepSeek, ...) shows that brand's logo. (#47)
- [x] Endpoint test button. (#48) Checked both paths: connection refused shows a scrubbed message; a fake OpenAI-compatible server shows the answer and time.
- [~] Restart services button. (#49) Buttons render and call `sidecar_restart` (mocked in the browser); `cargo check` passes. Real restart needs the desktop app.
- [x] Try custom instructions and predefined styles side by side so the user picks the one they like. (#50) "Probar estilos" runs each style, "Usar este estilo" applies it.
- [x] Components are too wide: things that should take a third of the page take all of it. (#51)
