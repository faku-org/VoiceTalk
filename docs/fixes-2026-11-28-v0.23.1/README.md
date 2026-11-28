# Fixes 2026-11-28 (v0.23.1)

Three regressions Faku reported in the desktop app. `[ ]` pending · `[~]` partial · `[x]` done (ticked only after checking it).

## Dictado

- [~] "Hola Ether" and other short phrases come out in Russian or other languages.
  - Root cause: Phonon (the default since v0.10.0) recognises the language from the audio and has no language option; nothing in prefs, core or the sidecar constrained it. Short or quiet speech, and every interim text of a journal (v0.23.0 partials decode very short audio), can flip to any of its 25 languages.
  - Fix: `voice/.../language.py` checks the text against the user's languages (`VT_STT_LANGUAGES`, default `es,en`). Text mostly in a script none of them uses is decoded again with Canary forced to the first allowed language; if that is still foreign, or Canary cannot load, the text is dropped. Applies to finals and interim texts (`Engine.transcribe`).
  - Verified: `voice/tests/test_language.py` (script detection, forced re-decode, drop, load failure not retried), voice suite 74 passed. Not heard with a real microphone. Latin-script flips (for example to Portuguese) are not caught: only scripts are checked.

## Llamada

- [x] Call fails with "llm: HTTP 401".
  - Root cause: the call caches its LLM provider by `brainConfigKey`, which left the API key out on purpose ("it never changes within a process"). Since the key store (v0.21.0, ADR 0019) keys change while core runs, so a provider built before a key was saved or replaced kept the stale key and every turn got 401. The chat tab was worse: built once at startup from env only, ignoring the brain preferences.
  - Fix: `brainConfigKey` includes a short hash of the key (never the value); one shared `createBrainResolver` (preferences + current env, rebuilt when the key changes) serves the call and the chat tab.
  - Verified: `core/test/model-selection.test.ts` (key changed after first use rebuilds the provider), `core/test/llm.test.ts` (key hash in the cache key, value never in it). Core suite green. Not run against a real provider.
- [~] Call screen does not share the dictation/journal design system.
  - Inconsistencies found (Call vs journal, per `DESIGN.md`):
    1. Start/end button used its own class (no focus ring, no transition, 16 px padding); journal actions used another. Now one `actionClass` in `src/app/ui.tsx`, used by both.
    2. Status line was a bare word; the journal shows icon + word + clock ("color never travels alone"). Now one `SessionStatus` component with a phone icon.
    3. `text-sm`, `text-xs` and the deprecated `text-text-muted` alias instead of the type scale (`text-body`, `text-mono`, `text-muted`).
    4. Empty/placeholder copy in voseo ("Hablá", "Iniciá", "escribile") while the journal and Ether use neutral Spanish. Now neutral.
    5. Journal cards used `rounded-3xl`; the design system radius is `r-card` (`rounded-card`). Journal session cards and the transcript card now use it; the agent approval card uses it too instead of `rounded-control`.
  - Verified in the browser (screenshots: [before](call-before.jpg), [after](call-after.jpg)): start screen only. The in-call and in-journal states need a live call and were not seen. `bun run check` green.

## Checks

- `bun run check` (typecheck, oxlint, oxfmt, 638 tests): green.
- `voice` pytest: 74 passed.
