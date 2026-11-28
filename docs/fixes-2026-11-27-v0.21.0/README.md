# Fixes 2026-11-27 (v0.21.0)

Batch from Faku. `[ ]` pending · `[~]` partial · `[x]` done (ticked only after checking it).

## Keys

- [x] One central place for every key and for choosing the provider: Preferencias > Claves (Anthropic, OpenAI, xAI, custom endpoint, Cartesia, OpenRouter, Discord). Keys live in core (`secrets.json` in the app data dir), are applied to the process env and never reach the webview. Decision in [ADR 0019](../adr/0019-key-store.md). Checked in the app: saved a key (file `0600`, values masked), `Guardada aquí`, `Cerebro activo`.
- [x] Each row shows where the key comes from (saved here / system) and which feature uses it; the active brain and voice provider can be switched from the same screen. Checked in the app.
- [~] Import button: from a `.env` file or from the system environment. Import from the system checked in the app; file import covered by core tests, the native file dialog needs `tauri dev`.

## UI/UX

- [x] Preferencias uses the full width (no `max-w-xl` column). Checked at 1280 px.
- [x] No scrollbar (content still scrolls). Checked: `scrollbar-width: none`, nothing drawn.
- [~] No native frame buttons: frameless window with an in-app title bar (drag region, minimize, maximize, close). `decorations: false` + window capabilities + `TitleBar` are in; the buttons and drag need `tauri dev` to check.
- [x] Settings split into sections and sub-sections (Asistente > Cerebro, Voz, Agente) so there is no endless scroll. Rail with four groups and Asistente sub-tabs, checked in the app.
- [~] Gradient blur behind the bars that content passes under (title bar, settings navigation, save bar, recording bars). Save bar and sticky areas checked; the narrow-window pill bar and the title bar over scrolled content not looked at yet.
- [x] Button to hide the sidebar (title bar + shortcut), remembered. Checked: title bar button state, `Ctrl+B`, `inert` when hidden.
- [~] Update the house `DESIGN.md` and the WeFaber graph with the new patterns (see "Follow-ups"). Repo `DESIGN.md` updated; the house copy is in Follow-ups.

## Features

- [x] Keyboard shortcuts: registry, defaults, rebinding in Preferencias > Atajos. Checked: rebind, conflict message, `Ctrl+7` navigates.
- [x] Custom theming: accent color (presets + hex) on top of Azul, light and dark, with a contrast warning. Checked: Violeta repaints light and dark, cached for pre-paint; contrast warning has unit tests.
- [~] Dictation design after [Murmur](https://bluma.design/c/murmur): journal dictation card with an edge glow that follows the voice and words that flip in. Card, glow CSS and mic button are in and the glow was checked on a probe; not seen in a live journal session yet (needs the voice service).

## Follow-ups

- [ ] Sync the new patterns (gradient blur, frameless title bar, settings sections) into `~/.claude/standards/DESIGN.md` and the WeFaber graph. Needs Faku's OK: both live outside this repo.
- Reference for visual inspiration: [libraries.dev](https://libraries.dev/).
