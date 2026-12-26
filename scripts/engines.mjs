// The engines that read pictures of pages: tesseract.js's worker and its WebAssembly, and pdf.js's decoders for the
// picture formats of scans. They are served from our own site, taken from node_modules when the app is built or run, so
// that no copy of them lives in this repository and nothing is fetched from anywhere else.
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MODULES = resolve(dirname(fileURLToPath(import.meta.url)), "../node_modules");
const CORES = ["relaxedsimd-lstm", "simd-lstm", "lstm"].map((kind) => `tesseract-core-${kind}.wasm.js`);

/** Address → the file it is made from. */
export function engineFiles() {
  const files = { "ocr/worker.min.js": join(MODULES, "tesseract.js/dist/worker.min.js") };
  for (const name of CORES) files[`ocr/${name}`] = join(MODULES, "tesseract.js-core", name);
  // With their licences, which ask to go where the files go.
  for (const name of readdirSync(join(MODULES, "pdfjs-dist/wasm"))) {
    if (!name.startsWith("quickjs")) files[`pdfjs/wasm/${/^LICENSE/.test(name) ? `${name}.txt` : name}`] = join(MODULES, "pdfjs-dist/wasm", name);
  }
  return files;
}

const type = (path) => (path.endsWith(".js") ? "text/javascript" : path.endsWith(".wasm") ? "application/wasm" : "text/plain");

/** @returns {import("vite").Plugin} */
export function engines() {
  let server = false;
  return {
    name: "engines",
    configResolved(config) { server = !!config.build.ssr; },
    generateBundle() {
      // Only the app's own pages ask for these, not the server's build.
      if (server) return;
      for (const [fileName, from] of Object.entries(engineFiles())) this.emitFile({ type: "asset", fileName, source: readFileSync(from) });
    },
    configureServer(server) {
      const files = engineFiles();
      server.middlewares.use((req, res, next) => {
        const from = files[(req.url ?? "").split("?")[0].slice(1)];
        if (!from) return next();
        res.setHeader("Content-Type", type(from));
        res.end(readFileSync(from));
      });
    },
  };
}
