export interface FileChange {
  /** Relative to the repository root. */
  path: string;
  content: string;
}
export interface CommitRequest {
  message: string;
  /** Conflict unless the head is still this revision. Omitted for the server's own commits. */
  baseRevision?: string | undefined;
  /**
   * The files to write, computed inside the writer queue from the working copy as
   * it is then. `read` returns null for a file that does not exist. No changes, or
   * changes equal to what is there, make no commit.
   */
  changes: (read: (path: string) => Promise<string | null>) => Promise<FileChange[]>;
  /** Runs on a copy with the changes applied; a throw stops the commit. */
  check: (mainFile: string) => Promise<void>;
}
export interface Repo {
  /** Absolute path of the main journal in the working copy. */
  mainFile(): string;
  /** Revision id of the working copy: the git HEAD (a content hash in the fs version). */
  head(): Promise<string>;
  /** Reads a file by path relative to the working copy. NotFound outside it. */
  readFile(path: string): Promise<string>;
  /**
   * The single writer (ADR 0007): runs one at a time. The changes are checked on a
   * copy, then written, committed and pushed. Returns the new revision. A push the
   * remote rejects is rebased; a rebase conflict is a Conflict and nothing is pushed.
   */
  commit(request: CommitRequest): Promise<string>;
  /**
   * Fetches and fast-forwards to the remote, pushing local commits a failed push
   * left behind. Returns the new head. The fs version has no remote.
   */
  fetch(): Promise<string>;
}
