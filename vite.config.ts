import { licences } from "./scripts/licences.mjs";
import { pdfWorker } from "./scripts/pdf-worker.mjs";
import { engines } from "./scripts/engines.mjs";
import { lateStyles } from "./scripts/late-styles.mjs";
import { localSyncEnv } from "./scripts/sync-env.mjs";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { existsSync, readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { resolve } from "node:path";

// The hosted app is static files on Vercel; /api/* is proxied to the Railway Node backend.
// In `npm run dev` the plugin below answers /api/* with the same code, so nothing else is needed locally.

/** Server-only settings for local runs: .env.local (plus the older .dev.vars, if present). */
function serverEnv(mode: string, root: string): Record<string, string> {
  const env: Record<string, string> = { ...loadEnv(mode, root, "") };
  const file = `${root}/.dev.vars`;
  if (existsSync(file)) {
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
  return { ...env, ...localSyncEnv(root) };
}

function readerApi(): Plugin {
  let env: Record<string, string> = {};
  return {
    name: "reader-api",
    configResolved(config) { env = { ...serverEnv(config.mode, config.root), LOCAL_ONLY: "true", READER_USAGE_FILE: resolve(config.root, ".reader-data/usage.json") }; },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url || !(req.url === "/api" || req.url.startsWith("/api/") || req.url.startsWith("/api?"))) return next();
        try {
          const mod = await server.ssrLoadModule("/server/index.ts");
          const { handleRequest } = await server.ssrLoadModule("/worker/index.ts");
          const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v); else if (Array.isArray(v)) headers.set(k, v.join(", "));
          const hasBody = req.method !== "GET" && req.method !== "HEAD";
          const controller = new AbortController();
          res.on("close", () => { if (!res.writableEnded) controller.abort(); });
          const request = new Request(url, {
            method: req.method, headers, signal: controller.signal,
            ...(hasBody ? { body: Readable.toWeb(req) as ReadableStream, duplex: "half" } : {}),
          } as RequestInit);
          const response: Response = await handleRequest(request, mod.envFrom(env));
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          if (!response.body) return res.end();
          // pipeline destroys the source when the browser goes away, which cancels the stream (and the paid OpenAI request behind it).
          pipeline(Readable.fromWeb(response.body as never), res).catch(() => res.destroy());
        } catch (e) {
          server.ssrFixStacktrace(e as Error);
          console.error(e);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: "The local server failed.", code: "server" }));
        }
      });
    },
  };
}

const software = licences({ also: ["tailwindcss", "tesseract.js-core"] });

export default defineConfig({
  plugins: [react(), tailwindcss(), readerApi(), pdfWorker(), engines(), lateStyles(), software],
  worker: { plugins: () => [software.inWorkers()] },
  server: { host: "127.0.0.1", port: 5173, strictPort: true,
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.reader-data/**", "**/.dev.vars",
      "**/.backups/**", "**/.claude/**", "**/.wrangler/**", "**/.railway/**", "**/.vercel/**",
      "**/PLAN.md", "**/REVIEW-*.md", "**/prototypes/**", "**/*.textClipping"] },
  },
});
