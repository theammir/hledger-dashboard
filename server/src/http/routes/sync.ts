import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Sync } from "../../app/sync.ts";
import { NotFoundError } from "../../domain/errors.ts";
import { log } from "../../platform/log.ts";
import type { SyncTrigger } from "../../ports/jobs.ts";
import type { HttpEnv } from "../env.ts";
import { pushedBranch, verifyDelivery } from "../webhook.ts";

export interface WebhookConfig {
  secret: string;
  /** Pushes to other branches are acknowledged and ignored. */
  branch: string;
}

export function syncRoutes(sync: Sync, trigger: SyncTrigger, webhook: WebhookConfig | null) {
  return new Hono<HttpEnv>()
    .post("/", (c) => c.json(trigger.trigger("manual"), 202))
    .get("/runs", async (c) => c.json(await sync.runs(20)))
    .post("/webhook", bodyLimit({ maxSize: 5 * 1024 * 1024 }), async (c) => {
      if (!webhook) throw new NotFoundError("Webhooks are off: SYNC_WEBHOOK_SECRET is not set");
      const body = new Uint8Array(await c.req.arrayBuffer());
      const delivery = verifyDelivery((name) => c.req.header(name), body, webhook.secret);
      if (!delivery) {
        log.warn({ event: "webhook.rejected" });
        return c.text("The signature does not match", 401);
      }
      // Caught: recovers — a signed body that is not JSON has no branch, so the delivery is ignored
      // (204).
      const payload: unknown = await new Response(body).json().catch(() => null);
      const branch = delivery.event === "push" ? pushedBranch(payload) : null;
      log.info({ event: "webhook.received", forge: delivery.forge, hook: delivery.event, branch });
      if (branch !== webhook.branch) return c.body(null, 204);
      return c.json(trigger.trigger("webhook"), 202);
    });
}
