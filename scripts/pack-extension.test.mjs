import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";
import { buildServiceWorker } from "./build-sw.mjs";
import { packExtension, zip } from "./pack-extension.mjs";

const EXTENSION = resolve(dirname(fileURLToPath(import.meta.url)), "../extension");
const inTemp = async (work) => {
  const dir = await mkdtemp(join(tmpdir(), "paperdesk-pack-test-"));
  try { await work(dir); } finally { await rm(dir, { recursive: true, force: true }); }
};

/** Reads a zip the way an unpacking program does: from the list at the end to each file. */
function unzip(bytes) {
  const end = bytes.lastIndexOf(Buffer.from("PK\x05\x06", "latin1")), files = {};
  let at = bytes.readUInt32LE(end + 16);
  assert.equal(at + bytes.readUInt32LE(end + 12), end, "the list ends where the end begins");
  for (let left = bytes.readUInt16LE(end + 10); left > 0; left--) {
    assert.equal(bytes.readUInt32LE(at), 0x02014b50);
    const crc = bytes.readUInt32LE(at + 16), size = bytes.readUInt32LE(at + 24), long = bytes.readUInt16LE(at + 28), start = bytes.readUInt32LE(at + 42);
    const name = bytes.toString("utf8", at + 46, at + 46 + long);
    assert.equal(bytes.readUInt32LE(start), 0x04034b50);
    assert.equal(bytes.toString("utf8", start + 30, start + 30 + long), name);
    const data = bytes.subarray(start + 30 + long, start + 30 + long + size);
    assert.equal(crc32(data), crc, `${name} is whole`);
    files[name] = data;
    at += 46 + long;
  }
  return files;
}

test("a zip gives back what went in, names with accents and empty files too", () => {
  const entries = [{ name: "a.txt", data: Buffer.from("hello") }, { name: "über/leer.txt", data: Buffer.alloc(0) }, { name: "b.bin", data: Buffer.from([0, 255, 80, 75]) }];
  assert.deepEqual(unzip(zip(entries)), Object.fromEntries(entries.map((e) => [e.name, e.data])));
});

test("the same files always give the same zip, whenever they were written", () => inTemp(async (dir) => {
  for (const [folder, order] of [["one", ["manifest.json", "b.js", "a.js"]], ["two", ["a.js", "manifest.json", "b.js"]]]) {
    await mkdir(join(dir, folder, "icons"), { recursive: true });
    for (const name of order) await writeFile(join(dir, folder, name), `// ${name}`);
    await writeFile(join(dir, folder, "icons/16.png"), "png");
  }
  await utimes(join(dir, "two/a.js"), new Date(0), new Date(0));
  await packExtension(join(dir, "one"), join(dir, "one.zip"));
  await packExtension(join(dir, "two"), join(dir, "out/two.zip"));
  assert.ok((await readFile(join(dir, "one.zip"))).equals(await readFile(join(dir, "out/two.zip"))));
}));

test("the extension is complete: everything it names is in the zip, and nothing else is", () => inTemp(async (dir) => {
  await packExtension(EXTENSION, join(dir, "x.zip"));
  const files = unzip(await readFile(join(dir, "x.zip"))), names = Object.keys(files);
  const manifest = JSON.parse(files["manifest.json"]);
  const named = [manifest.background.service_worker, ...manifest.background.scripts, manifest.action.default_popup, ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon), "bridge.js"];
  for (const name of names.filter((n) => /\.(js|html)$/.test(n))) {
    const text = String(files[name]);
    for (const [, other] of text.matchAll(/(?:from |src=|href=)"(?:\.\/)?([\w./-]+\.(?:js|css))"/g)) named.push(other);
    assert.doesNotMatch(text, /(?:src|href)="(?:https?:)?\/\/|import\("|\beval\(|new Function/, `${name} brings no code from elsewhere`);
  }
  assert.deepEqual(names, [...new Set([...named, "manifest.json"])].sort());
  for (const [size, icon] of Object.entries(manifest.icons)) assert.equal(files[icon].readUInt32BE(16), Number(size), `${icon} is ${size} wide`);
}));

test("it asks for no more than it needs", async () => {
  const manifest = JSON.parse(await readFile(join(EXTENSION, "manifest.json"), "utf8"));
  assert.deepEqual(manifest.permissions.sort(), ["activeTab", "contextMenus", "scripting", "storage"]);
  assert.deepEqual([manifest.host_permissions, manifest.content_scripts, manifest.externally_connectable, manifest.web_accessible_resources], [undefined, undefined, undefined, undefined]);
  assert.deepEqual(manifest.optional_host_permissions, ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"]);
  assert.equal(manifest.incognito, "not_allowed");
});

test("the offline app leaves the zip out", () => inTemp(async (dir) => {
  await writeFile(join(dir, "index.html"), "app");
  const before = await buildServiceWorker(dir);
  await packExtension(EXTENSION, join(dir, "extension/paperdesk-extension.zip"));
  assert.ok(existsSync(join(dir, "extension/paperdesk-extension.zip")));
  assert.deepEqual(await buildServiceWorker(dir), before);
  assert.deepEqual((await readdir(dir)).sort(), ["extension", "index.html", "sw.js"]);
}));
