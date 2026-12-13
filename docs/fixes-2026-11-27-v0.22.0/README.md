# Fixes 2026-11-27 (v0.22.0)

Batch from Faku after trying the journal (v0.21.0). `[ ]` pending · `[~]` partial · `[x]` done (ticked only after checking it).

Browser checks ran against the real core (scratch data dir) with a fake STT server and a synthetic microphone; the speech models were not involved. Items that depend on the real models stay `[~]` until Faku tries them.

## Dictado (reconocimiento)

- [~] Fast speech comes back glued: "Nosé,estoyprobandoavercómofuncionaelsistemaensí." Strict respacing (`LlmCorrector.respace`, accepts only pure respacing) when `VT_LLM_URL` is set, plus a spacing heuristic. Unit-tested (voice `pytest`); not heard with the real model.
- [~] Quiet speech comes back as gibberish ("No sé qué decir" heard as "Ba niech kozas?"). Level normalization before the model (`audio.py`). Unit-tested; not heard with the real model.
- [~] Own vocabulary and phonetics: "Hola Ether" heard as "Hola Heater". Vocabulary editor checked in Preferencias > Asistente > Voz (term + misheard-as); correcting a word in the journal can remember it there (checked: "Ether ← Heater" appeared). Phonetic matching and hotwords unit-tested; not heard with the real model.

## Diario: pantalla

- [x] Ether centered.
- [x] Buttons in a horizontal row right above the input bar.
- [~] Dictation effect of [Murmur](https://bluma.design/c/murmur): a mound of light rises from the card's bottom edge and breathes with the voice, and particles fly to the words of each new line while the words rise in. It is an approximation ("pieces form the word's shape" is not literal); needs Faku's eye with a real voice.
- [~] Ether reacts to what is said and shows when she is listening: she stays in `listening` while the journal is open and follows the mic level. State checked; level response not checked (the synthetic mic is silent).
- [x] Click a word to correct it (inline edit, persists, shows the dotted mark on edited words).

## Diario: después de grabar

- [x] Review/recap when a journal ends: read it, correct words, mark passages (checked: correction and mark survive the end of the journal).
- [~] Section with the journals by day and by topic: new Diarios view (`Ctrl+5`). By day checked in the browser; by topic only unit-tested.
- [x] Global search across journals: literal and semantic, with a badge for each kind of match.
- [~] Link entries to each other: manual link and unlink checked in the browser; automatic relations by topic and by meaning are unit-tested only (they need LLM summaries and embeddings that the scratch run did not have).

## Found while checking

- [x] The day heading showed "27 De Noviembre" (CSS `capitalize`); now "Viernes, 27 de noviembre".
- [x] The search box showed two clear buttons; the browser's own is hidden.
