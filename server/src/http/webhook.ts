// Push webhooks from Forgejo (and Gitea) and GitHub (ADR 0007). Both sign the raw
// body with HMAC-SHA256 and the webhook's secret; they differ in the header:
//
// - Forgejo: `X-Forgejo-Signature: <hex>` (Gitea: `X-Gitea-Signature`)
// - GitHub:  `X-Hub-Signature-256: sha256=<hex>`
//
// Forgejo also sends GitHub's headers for compatibility, so its own header is
// checked first. Only the HMAC is trusted; nothing in the payload is.
import { createHmac, timingSafeEqual } from "node:crypto";

export type Forge = "forgejo" | "github";

export interface VerifiedDelivery {
  forge: Forge;
  /** `push`, `ping`, … from the forge's event header. */
  event: string;
}

type Headers = (name: string) => string | undefined;

function sameHex(expected: string, received: string): boolean {
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(received, "hex");
  return a.length === b.length && b.length > 0 && timingSafeEqual(a, b);
}

/** Returns the forge and event if the signature matches, null otherwise. */
export function verifyDelivery(
  header: Headers,
  body: Uint8Array,
  secret: string,
): VerifiedDelivery | null {
  const digest = createHmac("sha256", secret).update(body).digest("hex");
  const forgejo = header("x-forgejo-signature") || header("x-gitea-signature");
  if (forgejo) {
    if (!sameHex(digest, forgejo.trim())) return null;
    const event = header("x-forgejo-event") ?? header("x-gitea-event") ?? "";
    return { forge: "forgejo", event };
  }
  const github = header("x-hub-signature-256");
  if (github?.startsWith("sha256=")) {
    if (!sameHex(digest, github.slice("sha256=".length).trim())) return null;
    return { forge: "github", event: header("x-github-event") ?? "" };
  }
  return null;
}

/** The branch a push event is for, or null if the payload has no branch ref. */
export function pushedBranch(payload: unknown): string | null {
  const ref = (payload as { ref?: unknown } | null)?.ref;
  return typeof ref === "string" && ref.startsWith("refs/heads/")
    ? ref.slice("refs/heads/".length)
    : null;
}
