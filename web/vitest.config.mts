import { defineConfig } from "vitest/config";

// Unit tests for pure modules (Node environment, no DOM). The inline PostCSS config stops Vite from loading
// postcss.config.mjs: its Next.js string-plugin form is rejected by Vite's loader, and no test imports CSS.
export default defineConfig({
  css: { postcss: {} },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
