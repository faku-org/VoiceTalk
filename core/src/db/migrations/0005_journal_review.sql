-- Journal review (ADR 0020). A line can be marked while reviewing, and a corrected line keeps what the STT heard
-- (`original`, NULL until the first correction). `session_links` holds only the links the user made by hand:
-- the automatic ones (same topics, similar notes) are computed on read, so they never go stale. A pair is stored once,
-- with the smaller id first.
ALTER TABLE utterances ADD COLUMN marked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE utterances ADD COLUMN original TEXT;

CREATE TABLE session_links (
  a TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  b TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (a, b),
  CHECK (a < b)
);

CREATE INDEX session_links_b ON session_links(b);
