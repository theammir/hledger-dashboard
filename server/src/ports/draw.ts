import type { DrawFacts } from "../domain/checks/draw.ts";

export interface DrawSize {
  width: number;
  height: number;
}

/**
 * Draws an ECharts option without a browser and reports what came of it (ADR 0027).
 * Judging the facts is the draw checks' job, in domain/checks/draw.ts.
 */
export interface Drawer {
  draw(option: Record<string, unknown>, size: DrawSize): DrawFacts;
}
