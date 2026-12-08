// Account roles come from server/config/accounts.json so the author can follow
// changes to their account structure without code changes (tasks/task2/domain.md).
import { z } from "zod";
import { ValidationError } from "./errors.ts";

export const REQUIRED_ROLES = ["asset", "liability", "income", "expense", "invested"] as const;

const ConfigSchema = z.object({
  defaultCurrency: z.string().min(1),
  roles: z.record(z.string().regex(/^[a-z_]+$/), z.array(z.string().min(1)).min(1)),
});

export type AccountsConfig = z.infer<typeof ConfigSchema>;
export type RoleMatcher = (account: string) => string[];

/**
 * Checks the shape of the config and that the core roles exist. Whether each
 * pattern is a valid regular expression is checked where the file is loaded
 * (server/src/adapters/config/accounts.ts), because RegExp reports that by throwing.
 */
export function parseAccountsConfig(json: unknown): AccountsConfig {
  const parsed = ConfigSchema.safeParse(json);
  if (!parsed.success) {
    throw new ValidationError(
      "server/config/accounts.json is invalid",
      parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    );
  }
  const missing = REQUIRED_ROLES.filter((role) => !(role in parsed.data.roles));
  if (missing.length > 0) {
    throw new ValidationError(
      `server/config/accounts.json is missing roles: ${missing.join(", ")}`,
    );
  }
  return parsed.data;
}

export function compileRoles(config: AccountsConfig): RoleMatcher {
  const compiled = Object.entries(config.roles).map(
    ([role, patterns]) => [role, patterns.map((p) => new RegExp(p, "i"))] as const,
  );
  return (account) =>
    compiled.filter(([, regexes]) => regexes.some((r) => r.test(account))).map(([role]) => role);
}
