import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { isFine, licences, licenceText, packageOf } from "./licences.mjs";

test("only licences that suit an app that may be sold are fine", () => {
  for (const fine of ["MIT", "Apache-2.0", "(MPL-2.0 OR Apache-2.0)", "MIT AND ISC", "GPL-3.0 OR MIT"]) assert.ok(isFine(fine), fine);
  for (const not of ["GPL-3.0", "AGPL-3.0-or-later", "MIT AND AGPL-3.0", "SEE LICENSE IN LICENSE", "UNLICENSED", "", undefined]) assert.ok(!isFine(not), String(not));
});

test("finds the package a file belongs to", () => {
  assert.equal(packageOf("/app/node_modules/dexie/dist/dexie.mjs"), "/app/node_modules/dexie");
  assert.equal(packageOf("\0/app/node_modules/@tiptap/core/node_modules/@x/y/a.js?commonjs"), "/app/node_modules/@tiptap/core/node_modules/@x/y");
  assert.equal(packageOf("C:\\app\\node_modules\\react\\index.js"), "C:/app/node_modules/react");
  assert.equal(packageOf("/app/src/main.tsx"), "");
});

test("says each licence once, under the names of all that share it, and refuses an unsuitable one", async () => {
  const dir = await mkdtemp(join(tmpdir(), "reader-licences-"));
  const make = async (name, about, licence) => {
    await mkdir(join(dir, name));
    await writeFile(join(dir, name, "package.json"), JSON.stringify({ name, version: "1.2.3", ...about }));
    if (licence) await writeFile(join(dir, name, "LICENSE.md"), licence);
    return join(dir, name);
  };
  try {
    const all = [await make("one", { license: "MIT" }, "Copyright Ann\r\nDo as you like."), await make("two", { license: "MIT" }, "Copyright Ann\nDo as you like."), await make("three", { license: "ISC", author: { name: "Ben" } })];
    const text = licenceText([...all, all[0]]);
    assert.equal(text.split("Do as you like.").length, 2);
    assert.match(text, /one 1\.2\.3\ntwo 1\.2\.3\nLicence: MIT/);
    assert.match(text, /three 1\.2\.3\nLicence: ISC\n=+\n\nLicence: ISC\nBy Ben/);
    const bad = await make("four", { license: "AGPL-3.0" });
    assert.throws(() => licenceText([bad]), /four is shared under AGPL-3\.0/);
    const none = await make("five", {});
    assert.throws(() => licenceText([none]), /five is shared under no licence that it names/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("a web worker's packages are named too, and the server's are checked", async () => {
  const dir = await mkdtemp(join(tmpdir(), "reader-licences-build-"));
  const put = async (path, text) => { await mkdir(dirname(join(dir, path)), { recursive: true }); await writeFile(join(dir, path), text); };
  const pkg = async (name, license) => {
    await put(`node_modules/${name}/package.json`, JSON.stringify({ name, version: "1.0.0", license, type: "module", main: "index.js" }));
    await put(`node_modules/${name}/index.js`, "export default () => Math.random();\n");
  };
  const make = (options = {}) => {
    const software = licences();
    return build({ root: dir, configFile: false, logLevel: "silent", plugins: [software], worker: { format: "es", plugins: () => [software.inWorkers()] }, build: { write: false, ...options } });
  };
  try {
    await pkg("in-the-worker", "ISC");
    await pkg("beside-the-server", "MIT");
    await put("index.html", '<script type="module" src="/main.js"></script>');
    await put("main.js", 'new Worker(new URL("./w.js", import.meta.url), { type: "module" });\n');
    await put("w.js", 'import one from "in-the-worker";\npostMessage(one());\n');
    await put("server.js", 'import one from "beside-the-server";\nimport "node:fs";\nconsole.log(one());\n');
    const out = await make();
    assert.match(String(out.output.find((file) => file.fileName === "licences.txt").source), /in-the-worker 1\.0\.0/);
    await make({ ssr: "server.js" });
    await pkg("in-the-worker", "AGPL-3.0");
    await assert.rejects(make(), /in-the-worker is shared under AGPL-3\.0/);
    await pkg("beside-the-server", "AGPL-3.0");
    await assert.rejects(make({ ssr: "server.js" }), /beside-the-server is shared under AGPL-3\.0/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("the build names what it is made from", (t) => {
  const file = resolve(dirname(fileURLToPath(import.meta.url)), "../dist/licences.txt");
  if (!existsSync(file)) return t.skip("there is no build yet");
  const text = readFileSync(file, "utf8");
  for (const name of ["react", "dexie", "dompurify", "pdfjs-dist", "@tiptap/core", "@mozilla/readability", "tailwindcss"]) assert.match(text, new RegExp(`^${name.replace("/", "\\/")} \\d`, "m"), name);
  assert.match(text, /Apache License/);
  assert.match(text, /Copyright \(c\) .*(Meta|Facebook)/);
});
