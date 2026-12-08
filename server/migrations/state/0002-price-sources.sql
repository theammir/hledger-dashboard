-- Where each commodity's prices come from, set in the dashboard (ADR 0017).
-- `source = 'manual'` marks a commodity that is never fetched and no longer
-- suggested; its quote and ticker are null.
CREATE TABLE price_source (
  commodity VARCHAR PRIMARY KEY,
  source VARCHAR NOT NULL,
  quote VARCHAR,
  ticker VARCHAR,
  version INTEGER NOT NULL,
  updated_at TIMESTAMP NOT NULL
);
