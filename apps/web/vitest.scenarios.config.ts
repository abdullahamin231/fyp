import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/** End-to-end scenarios against a LOCAL Supabase. Not part of `npm test`; see src/scenarios/README.md. */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/scenarios/**/*.scenario.ts"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
