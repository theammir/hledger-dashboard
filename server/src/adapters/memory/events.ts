import type { DashboardEvent, Events } from "../../ports/events.ts";

export function createMemoryEvents(): Events {
  const listeners = new Set<(event: DashboardEvent) => void>();
  return {
    publish: (event) => {
      for (const listener of listeners) listener(event);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
