# ADR 0019: Central key store and UI-local settings

- Status: accepted (`core/src/apikeys`, `src/features/preferences/areas/KeysArea.tsx`, `src/lib/localStore.ts`)
- Date: 2026-11-27
- Builds on: ADR 0007 (preferences in core), ADR 0004 and 0013 (voice providers), ADR 0012 (brain presets), ADR 0017 (Hermes agent).
- Batch: [fixes-2026-11-27-v0.21.0](../fixes-2026-11-27-v0.21.0/README.md)

## Context

Every key (Anthropic, OpenAI, xAI, a custom endpoint, Cartesia, OpenRouter, the Discord bot) was read from the
environment core started with. The UI could say whether a key existed but there was nowhere to put one, so the user had to
edit `.env` files and restart. Choosing a provider and giving it a key were two unrelated places.

## Decision

### Keys live in core, in `secrets.json`

- `KEY_CATALOG` (`core/src/apikeys/store.ts`) lists every key: its id, the environment variable the rest of core already
  reads, and whether it only takes effect after a restart (`openrouter`: the Hermes gateway inherits its environment when it
  starts; `discord`: the bot logs in once).
- The store is `secrets.json` in the app data dir, written atomically with mode `0600`, never inside the preferences file and
  never in the SQLite database. The folder is called `apikeys` because the house guard refuses writes to directories named
  `keys` or `secrets`.
- At startup `getKeyStore()` applies the saved keys to `process.env` before `loadConfig()`. A saved key wins over the
  system value; removing it brings the system value back. Because providers read the environment each time they are used
  (the voice key is part of the cache identity), a saved key applies without restarting, except the two marked `restart`.

### Values never leave core

GraphQL exposes `apiKeys { id env source restart }`, `setApiKey(id, value)` and `importApiKeys(source, path)`. `env` is the
variable name, `source` is `stored`, `system` or `none`. No query, mutation or log returns a key value. The webview learns
only whether each key exists and where it comes from. The preferences `keyStatus` reads the environment the store keeps
in step, so the brain and voice cards update as soon as a key is saved.

### Import

- From the system: core snapshots the environment it started with, before anything is applied, so "import from the
  system" always sees what the machine provides, even after the user saved or removed keys.
- From a file: a `.env` (`KEY=value`, `export KEY=value`, quotes). The native file dialog (Tauri) picks the path; in a plain
  browser the user types it. Files over 256 KiB are refused. Only variables in the catalog are read.
- Import saves every known key it finds and reports which ones changed; unknown variables are ignored.

### Provider choice sits beside the key

Each key card offers "Usar como cerebro" and "Usar como voz" for the providers it unlocks, applied at once through the same
preferences update as the Asistente area. The brain cards in Asistente link here when a key is missing.

### UI-local settings are not preferences

Sidebar hidden, shortcut bindings and the accent color belong to this installation's window, not to the assistant. They
live in webview storage through `createLocalStore` (`useSyncExternalStore`), with a parser per store so bad stored data
falls back to the default. The accent is also cached under its own key so `public/theme-init.js` can paint it before React
mounts (no flash). Core never needs them, so they do not travel through GraphQL.

## Consequences

- One place to set keys and choose providers; no `.env` editing for the common case.
- Keys sit unencrypted in a per-user folder, as `.env` files did. Encrypting them with the OS keychain is a possible next
  step; it would change the store, not the GraphQL surface.
- Restart-only keys say so in the UI instead of silently doing nothing.
- A saved key overrides a different system value without deleting it, which can surprise someone who changes the
  environment later; the card shows "Guardada aquí" to make it visible.
