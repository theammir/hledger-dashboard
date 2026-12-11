import { ApiError } from "./api.ts";

export interface ToastItem {
  id: number;
  message: string;
  processId: string;
}

let next = 0;
export const toasts = $state<ToastItem[]>([]);

/** Shows an error with its processId, so the matching log lines can be found. */
export function showError(error: unknown): void {
  const item: ToastItem =
    error instanceof ApiError
      ? { id: next++, message: error.problem.detail, processId: error.problem.processId }
      : {
          id: next++,
          message: error instanceof Error ? error.message : String(error),
          processId: "",
        };
  toasts.push(item);
  setTimeout(() => {
    const index = toasts.findIndex((t) => t.id === item.id);
    if (index >= 0) toasts.splice(index, 1);
  }, 8000);
}
