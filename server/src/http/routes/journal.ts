import { sValidator } from "@hono/standard-validator";
import { Hono } from "hono";
import { z } from "zod";
import { listJournalFiles, readJournalFile, saveJournalFile } from "../../app/journal.ts";
import type { Deps } from "../../ports/deps.ts";
import type { HttpEnv } from "../env.ts";
import { onInvalid } from "../validate.ts";

export function journalRoutes(deps: Deps) {
  return new Hono<HttpEnv>()
    .get("/files", async (c) => c.json(await listJournalFiles(deps)))
    .get("/files/:path{.+}", async (c) => {
      const file = await readJournalFile(deps, decodeURIComponent(c.req.param("path")));
      c.header("ETag", file.revision);
      return c.json(file);
    })
    .put(
      "/files/:path{.+}",
      sValidator("header", z.object({ "if-match": z.string().min(1) }), onInvalid),
      sValidator("json", z.object({ content: z.string().max(10_000_000) }), onInvalid),
      async (c) =>
        c.json(
          await saveJournalFile(deps, {
            path: decodeURIComponent(c.req.param("path")),
            content: c.req.valid("json").content,
            baseRevision: c.req.valid("header")["if-match"],
          }),
        ),
    );
}
