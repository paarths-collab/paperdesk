import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { pdfWorker } from "./scripts/pdf-worker.mjs";

// Use `// @vitest-environment jsdom` in files that need a DOM.
export default defineConfig({
  plugins: [react(), pdfWorker()],
  test: { environment: "node", include: ["src/**/*.test.{ts,tsx}", "worker/**/*.test.ts", "server/**/*.test.ts"] },
});
