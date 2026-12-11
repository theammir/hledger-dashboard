// Where each tile goes on the 12-column grid (ADR 0018). A repeated widget has
// one tile per visible value, so the dashboard cannot place widgets at their
// stored positions as they are: the copies need room, and what is in their way
// moves down. Pure functions; Dashboard.svelte holds the reactive copy.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutItem {
  id: string;
  grid: Rect;
  /** Tiles the widget draws: 1 for a plain widget, one per visible value when repeated. */
  copies: number;
}

const COLUMNS = 12;

/**
 * The copies take the widget's size and run left to right from its `x`, wrapping
 * back to that `x` on the next row. Then every tile, taken from the top and from
 * the left, moves down until it overlaps no tile placed before it. A dashboard
 * without repeated widgets keeps its stored positions.
 */
export function layout(items: readonly LayoutItem[]): Map<string, Rect[]> {
  const ordered = [...items].sort((a, b) => a.grid.y - b.grid.y || a.grid.x - b.grid.x);
  const placed: Rect[] = [];
  const result = new Map<string, Rect[]>();
  for (const item of ordered) {
    const { x, y, w, h } = item.grid;
    const perRow = Math.max(1, Math.floor((COLUMNS - x) / w));
    const rects: Rect[] = [];
    for (let i = 0; i < Math.max(1, item.copies); i++) {
      const wanted = { x: x + (i % perRow) * w, y: y + Math.floor(i / perRow) * h, w, h };
      const rect = pushDown(wanted, placed);
      placed.push(rect);
      rects.push(rect);
    }
    result.set(item.id, rects);
  }
  return result;
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function pushDown(rect: Rect, placed: readonly Rect[]): Rect {
  let y = rect.y;
  for (;;) {
    const hit = placed.find((p) => overlaps({ ...rect, y }, p));
    if (!hit) return { ...rect, y };
    y = hit.y + hit.h;
  }
}

/** The values of a repeated widget in the order they first appear, without hidden ones. */
export function repeatValues(
  rows: ReadonlyArray<Record<string, unknown>>,
  column: string,
  hidden: readonly string[] = [],
): string[] {
  const values = [...new Set(rows.map((r) => String(r[column])))];
  return values.filter((v) => !hidden.includes(v));
}
