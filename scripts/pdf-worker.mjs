// pdf.js reads what a PDF says its signs mean ("ActualText") but doesn't hand it on with the text, and Hindi can only be
// read rightly with it. So the app uses a copy of pdf.js's worker that does, made from node_modules when it is built or
// run. pdf.js's own code is never part of this repository.
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WORKER = resolve(dirname(fileURLToPath(import.meta.url)), "../node_modules/pdfjs-dist/build/pdf.worker.min.mjs");
export const PDF_WORKER_ID = "virtual:pdf-worker";
const RESOLVED = `\0${PDF_WORKER_ID}`, SERVED = "/@paperdesk/pdf.worker.min.mjs";

/** Where getTextContent reports the start of a marked part. `$2` is what the minifier called its arguments. */
const PLACE = /(type:"beginMarkedContentProps",id:[^{}]*?(?:\$\{[^{}]*\}[^{}]*?)*?,tag:([\w$]+)\[0\]instanceof Name\?\2\[0\]\.name:null)/g;
const NOTE = "// Changed by Paperdesk: getTextContent also hands on the ActualText of a marked part. The rest is pdf.js as it is.\n";

/** pdf.js's worker with the one change. Stops when the place for it isn't there any more. */
export function patchWorker(source) {
  if ([...source.matchAll(PLACE)].length !== 1 || !source.includes("function stringToPDFString(")) {
    throw new Error("The PDF worker of pdfjs-dist has changed, so Paperdesk can’t make its copy of it. Update scripts/pdf-worker.mjs.");
  }
  return NOTE + source.replace(PLACE, (all, _, args) => `${all},actual:${args}[1]instanceof Dict&&"string"==typeof ${args}[1].get("ActualText")?stringToPDFString(${args}[1].get("ActualText")):null`);
}

const patched = () => patchWorker(readFileSync(WORKER, "utf8"));

/** For vite.config.ts: `import url from "virtual:pdf-worker"` is the address of the copy, on our own site.
 *  @returns {import("vite").Plugin} */
export function pdfWorker() {
  let building = false;
  return {
    name: "pdf-worker",
    configResolved(config) { building = config.command === "build"; },
    resolveId(id) { return id === PDF_WORKER_ID ? RESOLVED : undefined; },
    load(id) {
      if (id !== RESOLVED) return;
      if (!building) return `export default ${JSON.stringify(SERVED)};`;
      return `export default import.meta.ROLLUP_FILE_URL_${this.emitFile({ type: "asset", name: "pdf.worker.min.mjs", source: patched() })};`;
    },
    configureServer(server) {
      server.middlewares.use(SERVED, (_, res) => {
        res.setHeader("Content-Type", "text/javascript");
        res.end(patched());
      });
    },
  };
}
