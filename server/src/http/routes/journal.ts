import { sValidator } from "@hono/standard-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Journal } from "../../app/journal.ts";
import type { HttpEnv } from "../env.ts";
import { onInvalid } from "../validate.ts";

export function journalRoutes(journal: Journal) {
  return new Hono<HttpEnv>()
    .get("/files", async (c) => c.json(await journal.list()))
    .get("/files/:path{.+}", async (c) => {
      const file = await journal.read(decodeURIComponent(c.req.param("path")));
      c.header("ETag", file.revision);
      return c.json(file);
    })
    .put(
      "/files/:path{.+}",
      sValidator("header", z.object({ "if-match": z.string().min(1) }), onInvalid),
      sValidator("json", z.object({ content: z.string().max(10_000_000) }), onInvalid),
      async (c) =>
        c.json(
          await journal.save({
            path: decodeURIComponent(c.req.param("path")),
            content: c.req.valid("json").content,
            baseRevision: c.req.valid("header")["if-match"],
          }),
        ),
    );
}
