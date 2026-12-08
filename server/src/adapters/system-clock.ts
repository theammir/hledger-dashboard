import type { Clock } from "../ports/clock.ts";

export const systemClock: Clock = {
  today: () => new Date().toISOString().slice(0, 10),
  now: () => new Date(),
};
