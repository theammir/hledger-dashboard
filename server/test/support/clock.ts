import type { Clock } from "../../src/ports/clock.ts";

export function fixedClock(today: string): Clock {
  return { today: () => today, now: () => new Date(`${today}T12:00:00Z`) };
}
