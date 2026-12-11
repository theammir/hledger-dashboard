// Loads server/config/accounts.json (tasks/task2/domain.md, "Accounts and roles").
import { readFileSync } from "node:fs";
import { ValidationError } from "../../domain/errors.ts";
import { type AccountsConfig, parseAccountsConfig } from "../../domain/roles.ts";

export const DEFAULT_ACCOUNTS_FILE = new URL("../../../config/accounts.json", import.meta.url);

/** Reads and validates the account-role config. Throws ValidationError naming the problem. */
export function loadAccountsConfig(file: URL | string = DEFAULT_ACCOUNTS_FILE): AccountsConfig {
  let json: unknown;
  // Caught: translates — an unreadable or malformed file becomes a ValidationError naming the
  // config.
  try {
    json = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new ValidationError(`Cannot read the account roles config: ${(error as Error).message}`);
  }
  const config = parseAccountsConfig(json);
  for (const [role, patterns] of Object.entries(config.roles)) {
    for (const pattern of patterns) {
      // Caught: translates — RegExp throws on a bad pattern; zod cannot catch it inside a refine.
      try {
        new RegExp(pattern, "i");
      } catch {
        throw new ValidationError(`Role "${role}" has an invalid pattern: ${pattern}`, [
          { path: `roles.${role}`, message: "invalid regular expression" },
        ]);
      }
    }
  }
  return config;
}
