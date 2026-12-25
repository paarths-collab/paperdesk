// Packs the browser extension (extension/) into dist/extension/paperdesk-extension.zip, which Settings → Capture
// offers for download. The zip is written by hand, so that no package is needed, and the same files always give the
// same bytes: sorted names, one fixed date, nothing compressed (it is only a few pages of text).
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** 1 January 2020, 00:00, the way a zip writes it. */
const TIME = 0, DATE = ((2020 - 1980) << 9) | (1 << 5) | 1;

/** Entries ({ name, data }) → a zip file. */
export function zip(entries) {
  const files = [], list = [];
  let at = 0;
  for (const { name, data } of entries) {
    const path = Buffer.from(name, "utf8");
    // What the local header and the list at the end have in common: version, flags (UTF-8 names), stored, date, sizes.
    const about = Buffer.alloc(26);
    about.writeUInt16LE(20, 0);
    about.writeUInt16LE(0x0800, 2);
    about.writeUInt16LE(0, 4);
    about.writeUInt16LE(TIME, 6);
    about.writeUInt16LE(DATE, 8);
    about.writeUInt32LE(crc32(data), 10);
    about.writeUInt32LE(data.length, 14);
    about.writeUInt32LE(data.length, 18);
    about.writeUInt16LE(path.length, 22);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE((0o100644 << 16) >>> 0, 6); // an ordinary file, readable by all
    rest.writeUInt32LE(at, 10);
    files.push(Buffer.from("PK\x03\x04", "latin1"), about, path, data);
    list.push(Buffer.from("PK\x01\x02\x14\x03", "latin1"), about, rest, path);
    at += 30 + path.length + data.length;
  }
  const names = Buffer.concat(list), end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(names.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...files, names, end]);
}

/** Everything in the folder but its README, with the manifest at the top of the zip. */
async function filesIn(dir, prefix = "") {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "README.md") continue;
    if (entry.isDirectory()) found.push(...await filesIn(join(dir, entry.name), `${prefix}${entry.name}/`));
    else found.push({ name: prefix + entry.name, data: await readFile(join(dir, entry.name)) });
  }
  return found;
}

export async function packExtension(from = resolve(ROOT, "extension"), to = resolve(ROOT, "dist/extension/paperdesk-extension.zip")) {
  const files = (await filesIn(from)).sort((a, b) => (a.name < b.name ? -1 : 1));
  const bytes = zip(files);
  await mkdir(dirname(to), { recursive: true });
  await writeFile(to, bytes);
  return { files: files.map((f) => f.name), size: bytes.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { files, size } = await packExtension();
  console.log(`Browser extension: ${files.length} files, ${Math.ceil(size / 1024)} kB`);
}
