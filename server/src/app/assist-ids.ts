// Short widget ids for the model (ADR 0025). Widget ids are UUIDv7s that share most
// of their digits, and cheap models mistype them. Each prompt numbers the widgets
// the model can see as w1, w2, …; every text sent to the model has the real ids
// replaced, and the ids in its tool calls are turned back before anything else
// sees them. Drafted widgets keep their short `draft-N` ids.

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

export interface ShortIds {
  /** Short id → real id, for the request's log line. */
  mapping: Record<string, string>;
  /** The text with every known real id replaced by its short id. */
  shorten(text: string): string;
  /** Tool arguments with `id` and each change's `widgetId` turned back into real ids. */
  resolve(args: unknown): unknown;
  /** "w1–w9", to answer an id that is not in the numbering. */
  range: string;
}

/** Numbers `ids` in the order given: the section's saved widgets, then other sections'. */
export function shortIds(ids: readonly string[]): ShortIds {
  const toShort = new Map(ids.map((id, i) => [id, `w${i + 1}`]));
  const toReal = new Map([...toShort].map(([real, short]) => [short, real]));
  const real = (value: unknown) =>
    typeof value === "string" ? (toReal.get(value) ?? value) : value;
  return {
    mapping: Object.fromEntries(toReal),
    shorten: (text) => text.replace(UUID, (id) => toShort.get(id) ?? id),
    resolve(args) {
      if (!args || typeof args !== "object") return args;
      const { id, changes, ...rest } = args as { id?: unknown; changes?: unknown };
      return {
        ...rest,
        ...(id !== undefined ? { id: real(id) } : {}),
        ...(changes !== undefined
          ? {
              changes: Array.isArray(changes)
                ? changes.map((c) =>
                    c && typeof c === "object" && "widgetId" in c
                      ? { ...c, widgetId: real((c as { widgetId: unknown }).widgetId) }
                      : c,
                  )
                : changes,
            }
          : {}),
      };
    },
    range: ids.length === 0 ? "none" : ids.length === 1 ? "w1" : `w1–w${ids.length}`,
  };
}
