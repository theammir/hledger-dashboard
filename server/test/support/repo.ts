import type { Repo } from "../../src/ports/repo.ts";

/** One file edited against a base revision, as the web editor saves it. */
export const commitEdit = (
  repo: Repo,
  edit: { path: string; content: string; baseRevision: string },
  check: (mainFile: string) => Promise<void>,
) =>
  repo.commit({
    message: `Edit ${edit.path}`,
    baseRevision: edit.baseRevision,
    changes: async () => [{ path: edit.path, content: edit.content }],
    check,
  });
