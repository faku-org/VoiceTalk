-- Journal review (ADR 0020, v0.23.0). The user can mark a stretch of words inside a line, not only the whole line.
-- `highlights` is a JSON array of the marked snippets (as written); the screen finds them in the line by their words,
-- so a correction elsewhere in the line does not lose them.
ALTER TABLE utterances ADD COLUMN highlights TEXT NOT NULL DEFAULT '[]';
