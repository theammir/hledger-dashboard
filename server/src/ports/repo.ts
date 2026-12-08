export interface JournalEdit {
  path: string;
  content: string;
  baseRevision: string;
}
export interface Repo {
  /** Absolute path of the main journal in the working copy. */
  mainFile(): string;
  /** Revision id of the working copy: the git HEAD (a content hash in the fs version). */
  head(): Promise<string>;
  /** Reads a file by path relative to the working copy. NotFound outside it. */
  readFile(path: string): Promise<string>;
  /**
   * The single writer (ADR 0007): runs one at a time. Conflict if baseRevision is
   * not the head; `check` runs on a copy with the edit applied, and only if it
   * passes is the edit written, committed and pushed. Returns the new revision.
   * A push the remote rejects is rebased; a rebase conflict is a Conflict and
   * nothing is pushed.
   */
  commitEdit(edit: JournalEdit, check: (mainFile: string) => Promise<void>): Promise<string>;
  /**
   * Fetches and fast-forwards to the remote, pushing local commits a failed push
   * left behind. Returns the new head. The fs version has no remote.
   */
  fetch(): Promise<string>;
}
