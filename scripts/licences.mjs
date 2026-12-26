// What the app is built from belongs to other people, who share it under licences that ask to be named with it. This
// writes them to licences.txt, for the packages that really are in the app's pages and web workers, and stops the build
// when one of them is shared under terms that don't suit an app that may be sold (the GPL and the AGPL, or none at all).
// The server's build keeps its packages beside it rather than inside: they are checked, not listed.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { join } from "node:path";

/** Licences that only ask to be passed on with the code. */
const FINE = new Set(["MIT", "MIT-0", "ISC", "BSD-2-Clause", "BSD-3-Clause", "0BSD", "Apache-2.0", "BlueOak-1.0.0", "CC0-1.0", "Unlicense", "Zlib", "OFL-1.1"]);
/** One of the licences that are offered has to be fine ("(MPL-2.0 OR Apache-2.0)"), or all that apply together.
 *  @param {string | undefined} licence */
export function isFine(licence) {
  return String(licence ?? "").replace(/[()]/g, " ").split(/\s+OR\s+/).some((some) => some.trim() !== "" && some.split(/\s+AND\s+/).every((one) => FINE.has(one.trim())));
}

/** The folder of the package a file belongs to, or "" for our own files.
 *  @param {string} file */
export function packageOf(file) {
  const path = file.replace(/^\0+/, "").replace(/\\/g, "/").replace(/\?.*$/, ""), at = path.lastIndexOf("/node_modules/");
  if (at < 0) return "";
  const [scope, name] = path.slice(at + 14).split("/");
  return path.slice(0, at + 14) + (scope.startsWith("@") ? `${scope}/${name}` : scope);
}

/** The text for a list of package folders: every licence once, under the names of all that share it.
 *  @param {string[]} folders */
export function licenceText(folders) {
  const byText = new Map();
  for (const folder of [...new Set(folders)].sort((a, b) => a.localeCompare(b))) {
    const about = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")), licence = typeof about.license === "string" ? about.license : about.license?.type;
    if (!isFine(licence)) throw new Error(`${about.name} is shared under ${licence || "no licence that it names"}. Check whether Paperdesk may include it, then add the licence to scripts/licences.mjs or leave the package out.`);
    const files = readdirSync(folder).filter((name) => /^(licen[cs]e|copying|notice)/i.test(name)).sort();
    const text = files.map((name) => readFileSync(join(folder, name), "utf8").replace(/\r/g, "").trim()).join("\n\n") || `Licence: ${licence}${about.author ? `\nBy ${typeof about.author === "string" ? about.author : about.author.name}` : ""}`;
    const one = byText.get(text) ?? { licence, names: [] };
    one.names.push(`${about.name} ${about.version}`);
    byText.set(text, one);
  }
  const line = "=".repeat(78);
  return "Paperdesk is built with the open-source software below. Thank you to everyone who made it.\nThe typefaces and their licences are in typefaces.txt.\n\n" +
    [...byText].map(([text, { licence, names }]) => `${line}\n${names.join("\n")}\nLicence: ${licence}\n${line}\n\n${text}\n`).join("\n");
}

/** The package folders whose files are in a build.
 *  @param {Record<string, any>} bundle */
const inside = (bundle) => Object.values(bundle).flatMap((file) => (file.type === "chunk" ? file.moduleIds : [])).map(packageOf).filter((folder) => folder && existsSync(join(folder, "package.json")));

/** The packages a build asks for by name and doesn't contain, as the server's does.
 *  @param {Record<string, any>} bundle */
const beside = (bundle) => Object.values(bundle).flatMap((file) => (file.type === "chunk" ? [...file.imports, ...file.dynamicImports] : []))
  .filter((id) => !(id in bundle) && !isBuiltin(id) && /^[@a-z0-9]/i.test(id) && !id.includes(":")).map((id) => id.split("/").slice(0, id.startsWith("@") ? 2 : 1).join("/"));

/** For vite.config.ts: adds licences.txt to the app's own files. `also` are packages that leave no file of theirs in the build, only text.
 *  A web worker is built on its own, so `inWorkers()` belongs in `worker.plugins`.
 *  @param {{ also?: string[] }} [options] @returns {import("vite").Plugin & { inWorkers: () => import("vite").Plugin }} */
export function licences({ also = [] } = {}) {
  let root = process.cwd(), server = false;
  /** @type {Set<string>} */
  const workers = new Set();
  const named = (/** @type {string[]} */ names) => names.map((name) => join(root, "node_modules", name));
  return {
    name: "licences",
    apply: "build",
    configResolved(config) { root = config.root; server = !!config.build.ssr; },
    buildStart() { workers.clear(); },
    inWorkers: () => ({ name: "licences-of-workers", generateBundle(_, bundle) { for (const folder of inside(bundle)) workers.add(folder); } }),
    generateBundle(_, bundle) {
      if (server) { licenceText([...inside(bundle), ...named(beside(bundle))]); return; }
      this.emitFile({ type: "asset", fileName: "licences.txt", source: licenceText([...inside(bundle), ...workers, ...named(also)]) });
    },
  };
}
