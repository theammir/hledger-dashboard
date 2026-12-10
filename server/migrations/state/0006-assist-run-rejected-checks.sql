-- Which checks rejected the model's proposals in each prompt (ADR 0027), as a JSON
-- object of check id to count, e.g. {"draw.series-drew-nothing": 2}. Per-model
-- totals are one query: sum the counts of json_each(rejected_checks) by model.
-- Rows written before this column existed have none.
ALTER TABLE assist_run ADD COLUMN rejected_checks VARCHAR NOT NULL DEFAULT '{}';
