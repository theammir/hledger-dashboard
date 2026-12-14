// Starts one server for the E2E run and hands its address and remote to the specs
// through the environment, which Playwright's workers inherit.
import { startServer } from "../support/server.ts";

export default async function globalSetup() {
  const server = await startServer("e2e");
  process.env.E2E_BASE_URL = server.baseUrl;
  process.env.E2E_REMOTE = server.remote.path;
  process.env.E2E_DIR = server.dir;
  return () => server.stop();
}
