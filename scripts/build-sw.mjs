import { createHash } from "node:crypto";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** The typeface files installed with the app: what both looks start with, in Latin letters (see src/fonts.css).
 *  Other typefaces and alphabets are kept when they are first used, so nobody downloads megabytes they never read in. */
export const FIRST_FONTS = [
  "lora-latin-wght-normal", "spectral-latin-400-normal", "spectral-latin-400-italic", "spectral-latin-700-normal",
  "fraunces-latin-opsz-normal", "fraunces-latin-opsz-italic", "ibm-plex-mono-latin-400-normal", "ibm-plex-mono-latin-500-normal",
];
const isFont = (path) => /\.woff2?$/.test(path);
const isFirst = (path) => FIRST_FONTS.some((name) => path.startsWith(`assets/${name}-`) && path.endsWith(".woff2"));

/** Include lazy chunks as well as the initial bundle, so a first visit installs a complete offline app. */
export async function buildServiceWorker(dist = resolve(HERE, "../dist")) {
  async function files(dir, prefix = "") {
    const entries = await readdir(dir, { withFileTypes: true });
    const nested = await Promise.all(entries.map((entry) => entry.isDirectory()
      ? files(join(dir, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`]));
    return nested.flat();
  }
  const paths = (await files(dist)).filter((path) => path !== "sw.js" && !path.endsWith(".map") && !path.startsWith("extension/")).sort();
  const template = await readFile(resolve(HERE, "../public/sw.js"), "utf8");
  const hash = createHash("sha256").update(template);
  for (const path of paths) hash.update(path).update("\0").update(await readFile(join(dist, path))).update("\0");
  const version = hash.digest("hex").slice(0, 16);
  // The lists of licences are read on a page of their own, which needs a connection anyway.
  // The engines that read pictures of pages are large and most people never need them: kept when they are first used.
  const shell = ["/", ...paths.filter((path) => (!isFont(path) || isFirst(path)) && !path.endsWith(".txt") && !/^(ocr|pdfjs)\//.test(path)).map((path) => `/${path}`)];
  // Browsers with a service worker all read .woff2; the older .woff files are never asked for.
  const later = paths.filter((path) => path.endsWith(".woff2") && !isFirst(path)).map((path) => `/${path}`);
  const source = template
    .replace(/const VERSION = .*?;/, `const VERSION = ${JSON.stringify(version)};`)
    .replace(/const SHELL = .*?;/, `const SHELL = ${JSON.stringify(shell)};`)
    .replace(/const LATER = .*?;/, `const LATER = ${JSON.stringify(later)};`);
  await writeFile(join(dist, "sw.js"), source);
  return { version, shell, later };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = resolve(HERE, "../dist");
  const { version, shell, later } = await buildServiceWorker(dist);
  const missing = FIRST_FONTS.filter((name) => !shell.some((url) => url.startsWith(`/assets/${name}-`)));
  if (missing.length) throw new Error(`The build has no typeface file called ${missing.join(", ")}. Update FIRST_FONTS in scripts/build-sw.mjs, or the app starts offline without it.`);
  const megabytes = async (urls) => ((await Promise.all(urls.map(async (url) => (await stat(join(dist, url === "/" ? "index.html" : url))).size))).reduce((a, b) => a + b, 0) / 1e6).toFixed(1);
  console.log(`Offline app: ${shell.length} files (${await megabytes(shell)} MB) installed, ${later.length} typeface files (${await megabytes(later)} MB) kept when they are used, version ${version}`);
}
