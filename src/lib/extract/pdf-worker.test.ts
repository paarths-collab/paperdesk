import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { patchWorker } from "../../../scripts/pdf-worker.mjs";

it("changes the worker of pdf.js that is installed, in one place, and says so", () => {
  const source = readFileSync("node_modules/pdfjs-dist/build/pdf.worker.min.mjs", "utf8"), made = patchWorker(source);
  expect(made.split("\n")[0]).toMatch(/^\/\/ Changed by Paperdesk/);
  expect(made.match(/,actual:[\w$]+\[1\]instanceof Dict&&/g)).toHaveLength(1);
});

it("stops the build with a plain sentence when pdf.js no longer has the place for the change", () => {
  expect(() => patchWorker("export const other = 1;")).toThrow(/pdfjs-dist has changed/);
});
