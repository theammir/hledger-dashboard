import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [svelte()],
  build: {
    // ECharts is one lazily loaded chunk of about 1.1 MB; the app shell stays small.
    chunkSizeWarningLimit: 1200,
  },
  server: {
    // The API runs separately in development (pnpm --filter server dev). API_URL
    // points at another one, e.g. a second server with its own DATA_DIR.
    proxy: { "/api": process.env.API_URL ?? "http://localhost:8787" },
  },
});
