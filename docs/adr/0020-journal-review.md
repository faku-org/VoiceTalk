# ADR 0020: Journal review, library, search, links and own vocabulary

- Status: accepted (`core/src/notes/{journal,repo,graphql}.ts`, `core/src/prefs/vocabulary-push.ts`, `src/features/journal`, `voice/src/voicetalk_voice`)
- Date: 2026-11-27
- Builds on: ADR 0018 (journal mode), ADR 0008 (sessions and notes), ADR 0003 (voice stack), ADR 0007 (preferences in core).
- Batch: [fixes-2026-11-27-v0.22.0](../fixes-2026-11-27-v0.22.0/README.md)

## Context

The journal of v0.21.0 listened and saved, but the text could not be touched, nothing happened after it ended, there was no
way back to an old journal, and the recognizer made three kinds of mistakes: glued words on fast speech, gibberish on quiet
speech, and names it did not know ("Ether" heard as "Heater").

## Decision

### Recognizer (voice sidecar)

- Phonetic glossary: a post-correction that matches by sound, not only by spelling, so "Heater" becomes "Ether" without an
  entry for it. Terms live in `voice/glossary.toml` (the product's own) and in the user's vocabulary.
- User vocabulary is a preference (`vocabulary: [{ term, heard[] }]`, at most `VOCABULARY_MAX` = 100). Core pushes it with
  `PUT /glossary` (`vocabulary-push.ts`) when the voice sidecar becomes reachable and whenever the preference changes. The
  user's terms come first, so they win a clash and the hotword slots (max 25, for backends that take hotwords).
- Respacing: a heuristic for glued text, and, when `VT_LLM_URL` is set, `LlmCorrector.respace`, which accepts the model's
  answer only when it is pure respacing (same letters in the same order, only spaces and punctuation spacing differ).
- Quiet speech: level normalization before the model (`audio.py`).

### Lines can be corrected and marked

Migration `0005_journal_review.sql`: `utterances.marked` (0/1) and `utterances.original` (what the STT heard, kept once a
line is corrected by hand), and the table `session_links(a, b, created_at)` (undirected: `CHECK a < b`, primary key `(a, b)`).

- GraphQL: `correctUtterance(sessionId, utteranceId, text)` and `markUtterance(sessionId, utteranceId, marked)`.
- Utterances are persisted when they arrive (`utteranceAdded`), so a correction made while the journal is open hits a row
  that exists; the notes pipeline at the end reads the corrected text from the database.
- The client learns the session id from a new first frame on `WS /call`: `{ "type": "session", "id": "..." }`.
- Correcting a word can also remember it: it is added to the vocabulary as `term` with the misheard form in `heard`.

### Library, search, links

- `sessions(source: "journal")` lists journals with their summary and topics (`raised`); the Diarios view (`Ctrl+5`) groups
  them by day or by topic.
- `searchSessions(query, source, limit)`: literal (accent- and case-folded) over the utterances plus semantic over the
  embeddings of the notes pipeline (`NoteSearch`, minimum score `SEMANTIC_MIN` = 0.45). A hit says which of the two matched.
- `linkSessions(a, b)` / `unlinkSessions(a, b)` store manual links. `relatedSessions(sessionId)` returns manual links first,
  then the ones computed on read: same topic (overlap of `raised`) and similar meaning (score at least `RELATED_MIN` = 0.35).
  Nothing automatic is stored, so it follows summaries and embeddings as they change.

### Screen (see DESIGN.md)

Ether centered and `listening` for as long as the journal is open and not paused, so she follows the voice level. The
transcript card is the Murmur dictation effect: a mound of light rises from the card's bottom edge and breathes with the
voice, and particles fly to the words of each new line while they rise in. Controls sit in one row right above the input
bar. Words are buttons: click to correct, bookmark to mark. When the journal ends the card stays as a review with the
summary and a "Listo" button.

## Consequences

- The migration is append-only; old databases get the columns with defaults and empty links.
- Automatic relations need summaries with topics and embeddings; without them only manual links and literal search appear.
- Recognizer fixes are covered by unit tests with fakes, not by the real models; the batch doc says which items still need
  a real-voice check.
