// Stage B state store: state.duckdb (tasks/task2/domain.md, "State is the app's
// own data"). SQL stays in this file and rows are parsed with zod (ADR 0015).
// One connection; every write is a single statement, so none of them needs an
// explicit transaction. The deferred migration steps (ADR 0034) get a connection of
// their own, so their transactions never take in a request's writes.
import { randomUUIDv7 } from "node:crypto";
import { type DuckDBConnection, DuckDBInstance, type DuckDBValue } from "@duckdb/node-api";
import { z } from "zod";
import { ConflictError, NotFoundError } from "../../domain/errors.ts";
import { DEFAULT_PRICES_FILE } from "../../domain/prices-journal.ts";
import {
  GridSchema,
  type Section,
  type Widget,
  WidgetDefinitionSchema,
  WidgetOriginSchema,
} from "../../domain/widget.ts";
import type { Clock } from "../../ports/clock.ts";
import type { PriceRow } from "../../ports/ledger.ts";
import type {
  AssistRun,
  PriceSourceConfig,
  Settings,
  StateStore,
  SyncRun,
} from "../../ports/state.ts";
import { DATA, INDEXES, type MigrationStep, migrate, STRUCTURE } from "./migrate.ts";

type Params = Record<string, DuckDBValue>;

const ISO = (column: string) => `strftime(${column}, '%Y-%m-%dT%H:%M:%S.%gZ')`;
const json = <T extends z.ZodType>(schema: T) =>
  z
    .string()
    .transform((text) => JSON.parse(text) as unknown)
    .pipe(schema);

const SETTINGS_KEY = "general";
const SettingRow = z
  .object({
    value: json(
      z.object({
        mainCurrency: z.string(),
        // Added after the first release; rows written before it get the default.
        pricesFile: z.string().default(DEFAULT_PRICES_FILE),
      }),
    ),
    version: z.number(),
  })
  .transform((r): Settings => ({ ...r.value, version: r.version }));

const WIDGET_COLUMNS = `CAST(id AS VARCHAR) AS id, CAST(section_id AS VARCHAR) AS section_id,
  definition, grid, origin, version, ${ISO("updated_at")} AS updated_at`;
const WidgetRow = z
  .object({
    id: z.string(),
    section_id: z.string(),
    definition: json(WidgetDefinitionSchema),
    grid: json(GridSchema),
    origin: WidgetOriginSchema,
    version: z.number(),
    updated_at: z.string(),
  })
  .transform(
    ({ updated_at, section_id, ...rest }): Widget => ({
      ...rest,
      sectionId: section_id,
      updatedAt: updated_at,
    }),
  );

const SECTION_COLUMNS = `CAST(id AS VARCHAR) AS id, title, position, collapsed, version,
  ${ISO("updated_at")} AS updated_at`;
const SectionRow = z
  .object({
    id: z.string(),
    title: z.string(),
    position: z.number(),
    collapsed: z.boolean(),
    version: z.number(),
    updated_at: z.string(),
  })
  .transform(({ updated_at, ...rest }): Section => ({ ...rest, updatedAt: updated_at }));

const PriceRowSchema = z.object({
  date: z.string(),
  base: z.string(),
  quote: z.string(),
  rate: z.string(),
});

const SOURCE_COLUMNS = `commodity, source, quote, ticker, version, ${ISO("updated_at")} AS updated_at`;
const PriceSourceRow = z
  .object({
    commodity: z.string(),
    source: z.string(),
    quote: z.string().nullable(),
    ticker: z.string().nullable(),
    version: z.number(),
    updated_at: z.string(),
  })
  .transform(({ updated_at, ...rest }): PriceSourceConfig => ({ ...rest, updatedAt: updated_at }));

const SyncRunRow = z
  .object({
    process_id: z.string(),
    trigger: z.enum(["webhook", "poll", "manual", "save"]),
    caused_by: z.array(z.string()),
    started_at: z.string(),
    finished_at: z.string(),
    outcome: z.enum(["ok", "skipped", "failed"]),
    revision: z.string().nullable(),
    error_code: z.string().nullable(),
  })
  .transform(
    (r): SyncRun => ({
      processId: r.process_id,
      trigger: r.trigger,
      causedBy: r.caused_by,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      outcome: r.outcome,
      revision: r.revision,
      errorCode: r.error_code,
    }),
  );

/** Sync runs kept for the status view; older ones are deleted on insert. */
const KEEP_SYNC_RUNS = 500;

const AssistRunRow = z
  .object({
    process_id: z.string(),
    started_at: z.string(),
    duration_ms: z.number(),
    model: z.string(),
    section_id: z.string(),
    outcome: z.enum(["proposed", "answered", "rejected", "failed"]),
    rounds: z.number(),
    failed_proposals: z.number(),
    rejected_checks: z.string(),
    prompt_tokens: z.number(),
    completion_tokens: z.number(),
    cost: z.number().nullable(),
    error_code: z.string().nullable(),
  })
  .transform(
    (r): AssistRun => ({
      processId: r.process_id,
      startedAt: r.started_at,
      durationMs: r.duration_ms,
      model: r.model,
      sectionId: r.section_id,
      outcome: r.outcome,
      rounds: r.rounds,
      failedProposals: r.failed_proposals,
      rejectedChecks: JSON.parse(r.rejected_checks) as Record<string, number>,
      promptTokens: r.prompt_tokens,
      completionTokens: r.completion_tokens,
      cost: r.cost,
      errorCode: r.error_code,
    }),
  );

/** What one deferred step did: the versions it applied, or why it failed. */
export type DeferredStepResult =
  | { step: string; ok: true; applied: number[] }
  | { step: string; ok: false; error: Error };

export async function createDuckDbState(options: {
  path: string;
  clock: Clock;
  defaultCurrency: string;
  /** Tests swap the folders; the server uses the real ones. */
  steps?: { structure: MigrationStep; deferred: MigrationStep[] };
}): Promise<
  StateStore & {
    /**
     * Steps 3 and 4 of ADR 0034 (data updates, then indexes), for after the server
     * listens. A failed step is reported, not thrown, so the other still runs; it is
     * tried again on the next start.
     */
    runDeferredMigrations(): Promise<DeferredStepResult[]>;
    close(): void;
  }
> {
  const steps = options.steps ?? { structure: STRUCTURE, deferred: [DATA, INDEXES] };
  const instance = await DuckDBInstance.create(options.path, {
    autoinstall_known_extensions: "false",
    autoload_known_extensions: "false",
  });
  const connection: DuckDBConnection = await instance.connect();
  await migrate(connection, steps.structure);
  const now = () => options.clock.now().toISOString();

  async function select<T>(schema: z.ZodType<T>, sql: string, params: Params = {}): Promise<T[]> {
    const reader = await connection.runAndReadAll(sql, params);
    return reader.getRowObjectsJson().map((row) => schema.parse(row));
  }

  await connection.run(`INSERT INTO setting VALUES ($key, $value, 1, $at) ON CONFLICT DO NOTHING`, {
    key: SETTINGS_KEY,
    value: JSON.stringify({ mainCurrency: options.defaultCurrency }),
    at: now(),
  });

  async function getWidget(id: string): Promise<Widget> {
    const [widget] = await select(
      WidgetRow,
      `SELECT ${WIDGET_COLUMNS} FROM widget WHERE id = $id`,
      {
        id,
      },
    );
    if (!widget) throw new NotFoundError(`Widget ${id} does not exist`);
    return widget;
  }

  /** A versioned write returned no row: decide between NotFound and Conflict (ADR 0015). */
  async function staleWidget(id: string, expected: number): Promise<never> {
    const current = await getWidget(id);
    throw new ConflictError(
      `Widget "${current.definition.title}" changed since version ${expected}`,
      { version: current.version },
    );
  }

  /** A versioned write returned no row: decide between NotFound and Conflict (ADR 0015). */
  async function stalePriceSource(commodity: string): Promise<never> {
    const [current] = await select(
      PriceSourceRow,
      `SELECT ${SOURCE_COLUMNS} FROM price_source WHERE commodity = $commodity`,
      { commodity },
    );
    if (!current) throw new NotFoundError(`${commodity} has no price source`);
    throw new ConflictError(`The source of ${commodity} changed`, { version: current.version });
  }

  /** A versioned write on a section returned no row: NotFound, still in use, or Conflict. */
  async function staleSection(id: string, expected: number): Promise<never> {
    const [current] = await select(
      SectionRow,
      `SELECT ${SECTION_COLUMNS} FROM section WHERE id = $id`,
      { id },
    );
    if (!current) throw new NotFoundError(`Section ${id} does not exist`);
    if (current.version === expected) {
      throw new ConflictError(`Section "${current.title}" still has widgets`, {
        version: current.version,
      });
    }
    throw new ConflictError(`Section "${current.title}" changed since version ${expected}`, {
      version: current.version,
    });
  }

  async function getSettings(): Promise<Settings> {
    const [settings] = await select(
      SettingRow,
      "SELECT value, version FROM setting WHERE key = $key",
      { key: SETTINGS_KEY },
    );
    if (!settings) throw new NotFoundError("Settings are missing");
    return settings;
  }

  return {
    getSettings,

    async saveSettings(next, expectedVersion) {
      const [saved] = await select(
        SettingRow,
        `UPDATE setting SET value = json_merge_patch(value, $patch), version = version + 1,
           updated_at = $at
         WHERE key = $key AND version = $version RETURNING value, version`,
        {
          key: SETTINGS_KEY,
          patch: JSON.stringify(next),
          version: expectedVersion,
          at: now(),
        },
      );
      if (saved) return saved;
      const current = await getSettings();
      throw new ConflictError("Settings changed since you loaded them", {
        version: current.version,
      });
    },

    listSections: () =>
      select(SectionRow, `SELECT ${SECTION_COLUMNS} FROM section ORDER BY position, id`),

    async insertSection(input) {
      const [section] = await select(
        SectionRow,
        `INSERT INTO section
         SELECT $id, $title, coalesce(max(position), 0) + 1, $collapsed, 1, $at FROM section
         RETURNING ${SECTION_COLUMNS}`,
        { id: randomUUIDv7(), title: input.title, collapsed: input.collapsed, at: now() },
      );
      if (!section) throw new Error("INSERT … RETURNING returned no row");
      return section;
    },

    async updateSection(id, patch, expectedVersion) {
      const [section] = await select(
        SectionRow,
        `UPDATE section SET title = $title, collapsed = $collapsed, position = $position,
           version = version + 1, updated_at = $at
         WHERE id = $id AND version = $version RETURNING ${SECTION_COLUMNS}`,
        {
          id,
          version: expectedVersion,
          title: patch.title,
          collapsed: patch.collapsed,
          position: patch.position,
          at: now(),
        },
      );
      return section ?? staleSection(id, expectedVersion);
    },

    async deleteSection(id, expectedVersion) {
      const reader = await connection.runAndReadAll(
        `DELETE FROM section WHERE id = $id AND version = $version
           AND NOT EXISTS (SELECT 1 FROM widget WHERE section_id = $id)
         RETURNING id`,
        { id, version: expectedVersion },
      );
      if (reader.currentRowCount === 0) await staleSection(id, expectedVersion);
    },

    listWidgets: () => select(WidgetRow, `SELECT ${WIDGET_COLUMNS} FROM widget ORDER BY id`),

    getWidget,

    async insertWidget(input) {
      const [widget] = await select(
        WidgetRow,
        `INSERT INTO widget (id, definition, grid, origin, version, updated_at, section_id)
         VALUES ($id, $definition, $grid, $origin, 1, $at, $section)
         RETURNING ${WIDGET_COLUMNS}`,
        {
          id: randomUUIDv7(),
          section: input.sectionId,
          definition: JSON.stringify(input.definition),
          grid: JSON.stringify(input.grid),
          origin: input.origin,
          at: now(),
        },
      );
      if (!widget) throw new Error("INSERT … RETURNING returned no row");
      return widget;
    },

    async updateWidget(id, patch, expectedVersion) {
      const [widget] = await select(
        WidgetRow,
        `UPDATE widget SET section_id = $section, definition = $definition, grid = $grid,
           version = version + 1, updated_at = $at
         WHERE id = $id AND version = $version RETURNING ${WIDGET_COLUMNS}`,
        {
          id,
          version: expectedVersion,
          section: patch.sectionId,
          definition: JSON.stringify(patch.definition),
          grid: JSON.stringify(patch.grid),
          at: now(),
        },
      );
      return widget ?? staleWidget(id, expectedVersion);
    },

    async deleteWidget(id, expectedVersion) {
      const reader = await connection.runAndReadAll(
        "DELETE FROM widget WHERE id = $id AND version = $version RETURNING id",
        { id, version: expectedVersion },
      );
      if (reader.currentRowCount === 0) await staleWidget(id, expectedVersion);
    },

    async addPendingPrices(rows: readonly PriceRow[]) {
      if (rows.length === 0) return 0;
      // The rows travel as one JSON parameter; DISTINCT ON drops duplicates within
      // the batch, ON CONFLICT those already pending.
      const reader = await connection.runAndReadAll(
        `INSERT INTO pending_price
         SELECT DISTINCT ON (date, base, quote) date, base, quote, rate, source, $at
         FROM (SELECT CAST(j->>'date' AS DATE) AS date, j->>'base' AS base,
                      j->>'quote' AS quote, j->>'rate' AS rate, j->>'source' AS source
               FROM (SELECT unnest(CAST($rows AS JSON[])) AS j))
         ON CONFLICT DO NOTHING RETURNING 1`,
        { rows: JSON.stringify(rows), at: now() },
      );
      return reader.currentRowCount;
    },

    pendingPrices: () =>
      select(
        PriceRowSchema,
        `SELECT strftime(date, '%Y-%m-%d') AS date, base, quote, rate
         FROM pending_price ORDER BY date, base, quote`,
      ),

    async deletePendingPrices(rows) {
      if (rows.length === 0) return;
      await connection.run(
        `DELETE FROM pending_price p USING
           (SELECT CAST(j->>'date' AS DATE) AS date, j->>'base' AS base, j->>'quote' AS quote
            FROM (SELECT unnest(CAST($rows AS JSON[])) AS j)) d
         WHERE p.date = d.date AND p.base = d.base AND p.quote = d.quote`,
        { rows: JSON.stringify(rows) },
      );
    },

    listPriceSources: () =>
      select(PriceSourceRow, `SELECT ${SOURCE_COLUMNS} FROM price_source ORDER BY commodity`),

    async savePriceSource(input, expectedVersion) {
      const params = {
        commodity: input.commodity,
        source: input.source,
        quote: input.quote,
        ticker: input.ticker,
        at: now(),
      };
      const [saved] =
        expectedVersion === null
          ? await select(
              PriceSourceRow,
              `INSERT INTO price_source VALUES ($commodity, $source, $quote, $ticker, 1, $at)
               ON CONFLICT DO NOTHING RETURNING ${SOURCE_COLUMNS}`,
              params,
            )
          : await select(
              PriceSourceRow,
              `UPDATE price_source SET source = $source, quote = $quote, ticker = $ticker,
                 version = version + 1, updated_at = $at
               WHERE commodity = $commodity AND version = $version RETURNING ${SOURCE_COLUMNS}`,
              { ...params, version: expectedVersion },
            );
      return saved ?? stalePriceSource(input.commodity);
    },

    async deletePriceSource(commodity, expectedVersion) {
      const reader = await connection.runAndReadAll(
        "DELETE FROM price_source WHERE commodity = $commodity AND version = $version RETURNING 1",
        { commodity, version: expectedVersion },
      );
      if (reader.currentRowCount === 0) await stalePriceSource(commodity);
    },

    async recordSyncRun(run: SyncRun) {
      await connection.run(
        `INSERT INTO sync_run VALUES ($processId, $trigger, CAST(CAST($causedBy AS JSON) AS VARCHAR[]),
           $startedAt, $finishedAt, $outcome, $revision, $errorCode)`,
        { ...run, causedBy: JSON.stringify(run.causedBy) },
      );
      await connection.run(
        `DELETE FROM sync_run WHERE process_id NOT IN
           (SELECT process_id FROM sync_run ORDER BY started_at DESC LIMIT ${KEEP_SYNC_RUNS})`,
      );
    },

    syncRuns: (limit) =>
      select(
        SyncRunRow,
        `SELECT CAST(process_id AS VARCHAR) AS process_id, trigger, caused_by,
           ${ISO("started_at")} AS started_at, ${ISO("finished_at")} AS finished_at,
           outcome, revision, error_code
         FROM sync_run ORDER BY started_at DESC, process_id DESC LIMIT $limit`,
        { limit },
      ),

    async recordAssistRun(run: AssistRun) {
      await connection.run(
        `INSERT INTO assist_run (process_id, started_at, duration_ms, model, section_id, outcome,
           rounds, failed_proposals, prompt_tokens, completion_tokens, cost, error_code,
           rejected_checks)
         VALUES ($processId, $startedAt, $durationMs, $model, $sectionId, $outcome, $rounds,
           $failedProposals, $promptTokens, $completionTokens, CAST($cost AS DOUBLE), $errorCode,
           $rejectedChecks)`,
        { ...run, rejectedChecks: JSON.stringify(run.rejectedChecks) },
      );
    },

    assistRuns: (limit) =>
      select(
        AssistRunRow,
        `SELECT CAST(process_id AS VARCHAR) AS process_id, ${ISO("started_at")} AS started_at,
           duration_ms, model, section_id, outcome, rounds, failed_proposals, rejected_checks,
           prompt_tokens, completion_tokens, cost, error_code
         FROM assist_run ORDER BY started_at DESC, process_id DESC LIMIT $limit`,
        { limit },
      ),

    async runDeferredMigrations() {
      const own = await instance.connect();
      const results: DeferredStepResult[] = [];
      for (const step of steps.deferred) {
        // Caught: reported — a failed data or index step must not stop the server (ADR 0034).
        try {
          results.push({ step: step.name, ok: true, applied: await migrate(own, step) });
        } catch (error) {
          results.push({ step: step.name, ok: false, error: error as Error });
        }
      }
      own.closeSync();
      return results;
    },

    close() {
      connection.closeSync();
      instance.closeSync();
    },
  };
}
