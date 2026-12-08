export interface JournalEdit {
  path: string;
  content: string;
  baseRevision: string;
}
export interface Repo {
  /** Absolute path of the main journal in the working copy. */
  mainFile(): string;
  /** Revision id of the working copy (stage A: content hash; stage B: git HEAD). */
  head(): Promise<string>;
  /** Reads a file by path relative to the working copy. NotFound outside it. */
  readFile(path: string): Promise<string>;
  /**
   * The single writer (ADR 0007): runs one at a time. Conflict if baseRevision is
   * not the head; `check` runs on a copy with the edit applied, and only if it
   * passes is the edit written. Returns the new revision.
   */
  commitEdit(edit: JournalEdit, check: (mainFile: string) => Promise<void>): Promise<string>;
  /** Stage A: no remote, returns head(). Stage B: fetch + fast-forward. */
  fetch(): Promise<string>;
}
