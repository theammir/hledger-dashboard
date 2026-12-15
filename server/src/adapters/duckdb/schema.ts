// Column-level schema of tasks/task2/domain.md. Data lives in `store`; ingest
// loads `staging` first and swaps in one transaction. Widgets see only the
// read-only views in `w1`, so an incompatible change can ship as `w2`.
const tables = (schema: string, keys: boolean) => `
CREATE TABLE ${schema}.revision (
  sha VARCHAR ${keys ? "PRIMARY KEY" : ""}, ingested_at TIMESTAMP NOT NULL, inputs VARCHAR NOT NULL);
CREATE TABLE ${schema}.txn (
  id INTEGER ${keys ? "PRIMARY KEY" : ""}, date DATE NOT NULL, date2 DATE, status VARCHAR NOT NULL,
  code VARCHAR, description VARCHAR, comment VARCHAR, source_file VARCHAR, source_line INTEGER);
CREATE TABLE ${schema}.posting (
  id INTEGER ${keys ? "PRIMARY KEY" : ""}, txn_id INTEGER NOT NULL, date DATE NOT NULL,
  account VARCHAR NOT NULL, commodity VARCHAR NOT NULL, amount DECIMAL(38,10) NOT NULL,
  cost_commodity VARCHAR, cost_amount DECIMAL(38,10), status VARCHAR NOT NULL,
  tags STRUCT(name VARCHAR, value VARCHAR)[] NOT NULL);
CREATE TABLE ${schema}.account (
  name VARCHAR ${keys ? "PRIMARY KEY" : ""}, parent VARCHAR, leaf VARCHAR NOT NULL,
  depth INTEGER NOT NULL, type VARCHAR, roles VARCHAR[] NOT NULL);
CREATE TABLE ${schema}.commodity (symbol VARCHAR ${keys ? "PRIMARY KEY" : ""}, kind VARCHAR NOT NULL, precision INTEGER NOT NULL);
CREATE TABLE ${schema}.price (
  date DATE NOT NULL, base VARCHAR NOT NULL, quote VARCHAR NOT NULL, rate VARCHAR NOT NULL,
  origin VARCHAR NOT NULL);
CREATE TABLE ${schema}.rate (
  date DATE NOT NULL, commodity VARCHAR NOT NULL, currency VARCHAR NOT NULL, rate DOUBLE NOT NULL
  ${keys ? ", PRIMARY KEY (date, commodity, currency)" : ""});
CREATE TABLE ${schema}.rate_basis (basis VARCHAR NOT NULL);`;

export const TABLES = [
  "revision",
  "txn",
  "posting",
  "account",
  "commodity",
  "price",
  "rate",
] as const;

/**
 * Swapped in with the others but not shown to widgets: what the rates were computed
 * from, as JSON, so the next ingest computes only the days that changed (ADR 0036).
 */
export const INTERNAL_TABLES = ["rate_basis"] as const;

export const SCHEMA_SQL = `
CREATE SCHEMA store; CREATE SCHEMA staging; CREATE SCHEMA w1;
${tables("store", true)}
${tables("staging", false)}
${TABLES.map((t) => `CREATE VIEW w1.${t} AS SELECT * FROM store.${t};`).join("\n")}
CREATE MACRO w1.valued_postings(cur) AS TABLE
  SELECT p.*, a.type AS account_type, a.roles, CAST(p.amount AS DOUBLE) * r.rate AS value
  FROM store.posting p
  JOIN store.account a ON a.name = p.account
  JOIN store.rate r ON r.date = p.date AND r.commodity = p.commodity AND r.currency = cur;
`;
