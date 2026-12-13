import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // Building a PDF and reading it back takes a moment on a cold start.
    testTimeout: 20_000,
  },
});
