# Fixes 2026-11-28 (v0.24.1)

Open-issue sweep. `[ ]` pending · `[~]` partial · `[x]` done (ticked only after checking it).

## Triage (already delivered by v0.23.0; issues left open for Faku to close)

- [x] #43 Fixed-height composer: `h-20` textarea, scrolled to the last line (`src/features/chat/Composer.tsx`). Checked in the v0.23.0 batch.
- [x] #45 Send button: `size-9`, grid-centered, `rounded-control` (same file).
- [x] #47 Brand logos: `BrandLogo` in `src/app/` used by keys, agent, assistant and voice areas.
- [x] #48 Endpoint test and #50 "Probar estilos" / "Usar este estilo": `preferences/areas/BrainTest.tsx`.
- [x] #51 Narrow fields: prefs fields no longer full width (v0.23.0 batch).
- [~] #38, #39, #42, #44, #46, #49: code and tests in place; end-to-end needs the desktop app / a real microphone (see the v0.23.0 notes).

## react-doctor debt (#33, #36, #54)

- [x] `PrefsProvider`: core retry is an abortable loop (`src/app/sleep.ts`), the rollback no longer reads state inside a `setState` updater (`effect-needs-cleanup`, `no-impure-state-updater`).
- [x] `coreClient.gql`: a non-OK response with no GraphQL errors throws instead of being parsed as success.
- [x] `OnboardingFlow.finish`: `saving` reset in `finally`.
- [x] `SelectionToolbar`: `onClose` through `useEffectEvent`.
- [x] #54 `usePoll` hook (`src/lib/usePoll.ts`, AbortController); `Recap` uses it. Conflicts likely with PR #53 in `JournalSession.tsx`.
- [x] `core`: independent loops in `codemode/ops.ts` and `discord-js-gateway.ts` run with `Promise.all`; the ingest scan loop is sequential on purpose (commented).
- [~] Left as false positive / deferred (reasons in the issue comments): compiler bailouts (`react-hooks-js/todo`), `Intl` hoists and `Set` lookups already hoisted, index keys on append-only lists, complexity/giant components, `LazyMotion`, `prefer-tag-over-role`, and everything under `src/features/preferences/**` and `src/features/call/*` (open PRs #53/#55).
