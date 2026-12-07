import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [svelte()],
  server: {
    // The API runs separately in development (pnpm --filter server dev).
    proxy: { "/api": "http://localhost:8787" },
  },
});
