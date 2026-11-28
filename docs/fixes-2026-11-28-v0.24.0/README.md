# Fixes 2026-11-28 (v0.24.0)

UI/UX controls and settings. `[x]` verified in the browser (screenshot in `shots/`) or by tests, `[~]` partial, `[ ]` pending.
Browser checks ran the web UI (Vite) against a live core with a stubbed Tauri bridge, at 800 px and 420 px wide.

## 1. General

- [x] 1. Tablist `w-fit max-w-full`, scrolls when narrow, for every tablist/radiogroup (`Segmented`). `shots/before-assistant.jpg` / `shots/after-assistant.jpg`, `shots/after-narrow-nav.jpg`
- [x] 2. "Detalle" empty state: icon and text on the centre line. `shots/after-sessions-detalle.jpg`
- [~] 3. Segmented controls: sliding marker (`layoutId`, instant under reduced motion), previous content kept while the new filter loads, loader only after 300 ms, content swap fades. Marker and no "Cargando" verified; reduced motion not exercised in the browser. `shots/before-view-flash.jpg`

## 2. Configuración

- [x] 4. Sticky section nav: max height = viewport - titlebar, own scroll (horizontal when narrow). `shots/after-narrow-nav.jpg`
- [x] 5. Nav buttons: `glass` surface (82 % surface + 12 px blur, opaque fallback under `prefers-reduced-transparency`).

## 3. UI

- [x] 6. Custom `Select` (listbox, keyboard, typeahead, flips above when there is no room) replaces every native `<select>`. `shots/after-hermes-select.jpg`; placement covered by `placement.test.ts`
- [x] 7. `label-inset` utility (`--r-card` + 4 px = 20 px) on labels above rounded cards. `shots/after-assistant.jpg`
- [x] 8. Brand marks: square viewBox centred on each mark's bbox; xAI (2.6:1) overflows its box sideways instead of shrinking. `shots/after-logos.png`
- [x] 9. `Slider` primitive (pointer, keys, focus ring) used in Decisiones and the colour hue; `sliderValue.test.ts`
- [x] 10. `ColorPicker`: swatch is the whole trigger, saturation/hue popover, text field for HEX 3/4/6/8, rgb(a), hsl(a), oklch, normalised to `#rrggbb`. `shots/after-colorpicker*.jpg`; `color.test.ts`

## 4. UX

- [x] 11. Hermes profiles from core (`agentProfiles`) in the new Select. [~] The "Hermes unreachable" fallback (text input + message) is covered by `listProfiles` tests, not seen in the browser. `shots/after-hermes-select.jpg`
- [~] 12. API key validation (`validateApiKey`): invalid verified live against Anthropic (`shots/after-key-invalid.jpg`), all verdicts and no-leak covered by `key-validate.test.ts` with mocked fetch. A real valid key was not tried.
- [x] 13. Autosave (900 ms debounce, only while valid, flush on leave, "Guardado", error state, Save button kept). `shots/after-autosave-saved.jpg`, `shots/after-autosave-invalid-not-saved.jpg`; `autosave.test.ts`

## 5. Follow-ups (feedback after review)

- [x] 14. Labels above fields/cards that were still flush left (shared `Field`, Agente, Reconocimiento, Captura, Vocabulario, Discord) now use `label-inset`.
- [~] 15. Ether's canvas clipped the ring on big reactions: the canvas is now 2.6 body radii per side (was 1.6) and overflows its layout slot, centred. Ring seen whole at rest; the clipping reactions themselves were not replayed.
- [x] 16. Hold and drag Ether anywhere on screen except the sidebar/title bar; she stays where dropped, a plain click still pokes her. Later: she flies back home on release; spring physics (k 140, damping ratio 0.72) for the body and the rig's ring sway is fed the body's motion, so the ring trails. Return to home verified; the feel of the damping and ring swing was not judged by eye (the browser pane throttles animation frames). `shots/after-ether-dragged.jpg`

## Not verified

- Light theme and reduced-motion appearance of the new controls.
- A valid API key against a real provider; Hermes down.
