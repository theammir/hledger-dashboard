import type { RoleMatcher } from "./roles.ts";

export interface AccountRow {
  name: string;
  parent: string | null;
  leaf: string;
  depth: number;
  type: string | null;
  roles: string[];
}

/**
 * hledger lists the accounts that are used or declared; drill-down also needs
 * every ancestor (Assets, Assets:Bank), so they are derived here.
 */
export function buildAccountRows(
  accounts: ReadonlyArray<{ name: string; type: string | null }>,
  rolesOf: RoleMatcher,
): AccountRow[] {
  const types = new Map<string, string | null>();
  for (const { name, type } of accounts) {
    const parts = name.split(":");
    for (let depth = 1; depth <= parts.length; depth++) {
      const ancestor = parts.slice(0, depth).join(":");
      if (!types.has(ancestor) || ancestor === name)
        types.set(ancestor, ancestor === name ? type : null);
    }
  }
  return [...types.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, type]) => {
      const parts = name.split(":");
      return {
        name,
        parent: parts.length > 1 ? parts.slice(0, -1).join(":") : null,
        leaf: parts.at(-1) ?? name,
        depth: parts.length,
        type,
        roles: rolesOf(name),
      };
    });
}
