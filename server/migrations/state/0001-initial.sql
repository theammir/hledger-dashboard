-- State store of tasks/task2/domain.md ("State is the app's own data").
-- Migrations only go forward (ADR 0015): fix a mistake with a new numbered file.

CREATE TABLE setting (
  key VARCHAR PRIMARY KEY,
  value JSON NOT NULL,
  version INTEGER NOT NULL,
  updated_at TIMESTAMP NOT NULL
);

CREATE TABLE widget (
  id UUID PRIMARY KEY,
  definition JSON NOT NULL,
  grid JSON NOT NULL,
  origin VARCHAR NOT NULL,
  version INTEGER NOT NULL,
  updated_at TIMESTAMP NOT NULL
);

-- The rate is kept as the text pricehist returned, so it is written to the
-- prices journal exactly as fetched.
CREATE TABLE pending_price (
  date DATE NOT NULL,
  base VARCHAR NOT NULL,
  quote VARCHAR NOT NULL,
  rate VARCHAR NOT NULL,
  source VARCHAR,
  fetched_at TIMESTAMP NOT NULL,
  PRIMARY KEY (date, base, quote)
);

CREATE TABLE sync_run (
  process_id UUID PRIMARY KEY,
  trigger VARCHAR NOT NULL,
  caused_by VARCHAR[] NOT NULL,
  started_at TIMESTAMP NOT NULL,
  finished_at TIMESTAMP NOT NULL,
  outcome VARCHAR NOT NULL,
  revision VARCHAR,
  error_code VARCHAR
);
