-- One row per assistant prompt, written when it ends whatever the outcome (ADR 0022),
-- so what the assistant costs is one query. `cost` is the provider's figure, null
-- when it reports none. Rows are kept: they are small, and totals span months.
CREATE TABLE assist_run (
  process_id UUID PRIMARY KEY,
  started_at TIMESTAMP NOT NULL,
  duration_ms INTEGER NOT NULL,
  model VARCHAR NOT NULL,
  section_id VARCHAR NOT NULL,
  outcome VARCHAR NOT NULL,
  rounds INTEGER NOT NULL,
  failed_proposals INTEGER NOT NULL,
  prompt_tokens INTEGER NOT NULL,
  completion_tokens INTEGER NOT NULL,
  cost DOUBLE,
  error_code VARCHAR
);
