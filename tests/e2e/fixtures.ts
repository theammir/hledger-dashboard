// The base URL and the journal remote of the server global-setup.ts started.
import { test as base, expect } from "@playwright/test";
import { type JournalRemote, openRemote } from "../support/remote.ts";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set; run the specs through playwright.config.ts`);
  return value;
}

// Playwright reads a fixture's dependencies from its first parameter, so fixtures
// without any take an empty pattern.
export const test = base.extend<{ remote: JournalRemote; api: ApiHelper }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright's fixture signature.
  baseURL: async ({}, use) => use(required("E2E_BASE_URL")),
  // biome-ignore lint/correctness/noEmptyPattern: Playwright's fixture signature.
  remote: async ({}, use) => use(openRemote(required("E2E_REMOTE"), required("E2E_DIR"))),
  api: async ({ request }, use) =>
    use({
      get: async (path) => (await request.get(`/api${path}`)).json(),
      put: async (path, body, headers = {}) => request.put(`/api${path}`, { data: body, headers }),
      post: async (path, body) => (await request.post(`/api${path}`, { data: body })).json(),
    }),
});
export { expect };

export interface ApiHelper {
  // biome-ignore lint/suspicious/noExplicitAny: JSON answers, checked by the specs.
  get(path: string): Promise<any>;
  put(path: string, body: unknown, headers?: Record<string, string>): Promise<{ status(): number }>;
  // biome-ignore lint/suspicious/noExplicitAny: JSON answers, checked by the specs.
  post(path: string, body: unknown): Promise<any>;
}

/** A transaction to append to a journal file. */
export const transaction = (date: string, payee: string, amount: number) =>
  `\n${date} * ${payee}\n    Expenses:Food  ${amount} UAH\n    Assets:Bank:Checking\n`;
