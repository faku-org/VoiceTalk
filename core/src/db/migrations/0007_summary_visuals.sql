-- Journal review (ADR 0020, v0.23.0). The summary may carry visual blocks the model chose to draw (a chart for
-- amounts, a flow for steps). JSON array of blocks from a closed catalog; the screen draws them, nothing runs.
ALTER TABLE summaries ADD COLUMN visuals TEXT NOT NULL DEFAULT '[]';
