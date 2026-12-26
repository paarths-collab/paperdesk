// Pictures from EPUB and Word files. They are made small enough for a phone and put inside the item, up to a limit
// that keeps the item light and lets it sync. The rest stay in the original file on this device, and the page keeps
// their place: <img data-asset="path in the file" width height alt>. reader/assets.ts shows those while reading.
import { escAttr } from "./blocks";
import type { Work } from "./steps";
import type { Bytes, Zip } from "./zip";

/** The longest side a picture is shown and saved at. */
const SIDE = 1000;
const COVER_SIDE = 600;
/** Files this small are kept as they are, if they aren't too large to show. */
const SMALL = 30_000;
/** Characters of picture data inside one item, at most. */
const ROOM = 2_000_000;
/** An item syncs as one packed piece of at most 4 MB. Packed words take about half a character per byte. */
const PACKED = 3_600_000, PER_BYTE = 0.5;

export interface Size { type: string; width: number; height: number }

const TYPES: [RegExp, string][] = [[/^\x89PNG/, "image/png"], [/^\xff\xd8\xff/, "image/jpeg"], [/^GIF8/, "image/gif"], [/^RIFF[\s\S]{4}WEBP/, "image/webp"], [/^BM/, "image/bmp"], [/^[\s\S]{4}ftypavi[fs]/, "image/avif"]];

export function typeOf(b: Bytes): string {
  const head = String.fromCharCode(...b.subarray(0, 600)), known = TYPES.find(([r]) => r.test(head))?.[1];
  return known ?? (/<svg[\s>]/i.test(new TextDecoder().decode(b.subarray(0, 4000))) ? "image/svg+xml" : "");
}

/** JPEG: the size is in the first "frame" part. Phones write photos sideways and say so in the part called Exif. */
function jpegSize(b: Bytes, v: DataView): [number, number] | null {
  let turned = false;
  for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
    const mark = b[i + 1], size = v.getUint16(i + 2);
    if (mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc) {
      const h = v.getUint16(i + 5), w = v.getUint16(i + 7);
      return turned ? [h, w] : [w, h];
    }
    if (mark === 0xe1 && v.getUint32(i + 4) === 0x45786966) turned = sideways(v, i + 10, Math.min(b.length, i + 2 + size));
    i += 2 + size;
  }
  return null;
}
function sideways(v: DataView, tiff: number, end: number): boolean {
  const little = v.getUint16(tiff) === 0x4949, list = tiff + v.getUint32(tiff + 4, little);
  for (let i = 0, at = list + 2; list + 2 < end && i < v.getUint16(list, little) && at + 12 <= end; i++, at += 12) {
    if (v.getUint16(at, little) === 0x0112) return v.getUint16(at + 8, little) > 4;
  }
  return false;
}

function svgSize(b: Bytes): [number, number] {
  const tag = /<svg\b[^>]*>/i.exec(new TextDecoder().decode(b.subarray(0, 8000)))?.[0] ?? "";
  const side = (name: string) => Number(new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(?:px|pt)?\\s*["']`, "i").exec(tag)?.[1] ?? 0);
  const box = /\sviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(tag);
  return [side("width") || Number(box?.[1] ?? 0) || 300, side("height") || Number(box?.[2] ?? 0) || 150];
}

/** A picture's kind and size from its first bytes, or null when they don't tell. */
export function sizeOf(b: Bytes): Size | null {
  const type = typeOf(b), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at: [number, number] | null = null;
  try {
    if (type === "image/png") at = [v.getUint32(16), v.getUint32(20)];
    else if (type === "image/gif") at = [v.getUint16(6, true), v.getUint16(8, true)];
    else if (type === "image/bmp") at = [v.getInt32(18, true), Math.abs(v.getInt32(22, true))];
    else if (type === "image/jpeg") at = jpegSize(b, v);
    else if (type === "image/svg+xml") at = svgSize(b);
    else if (type === "image/webp") {
      const how = String.fromCharCode(...b.subarray(12, 16)), three = (i: number) => v.getUint16(i, true) + v.getUint8(i + 2) * 65_536;
      if (how === "VP8X") at = [1 + three(24), 1 + three(27)];
      else if (how === "VP8L") { const n = v.getUint32(21, true); at = [1 + (n & 0x3fff), 1 + ((n >> 14) & 0x3fff)]; }
      else at = [v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff];
    }
  } catch { /* cut short */ }
  return at && at[0] > 0 && at[1] > 0 ? { type, width: Math.round(at[0]), height: Math.round(at[1]) } : null;
}

/** The size a picture is shown at: never enlarged, at most `side` on its longer side. */
export function fit(width: number, height: number, side = SIDE): { width: number; height: number } {
  const k = Math.min(1, side / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

export function dataUrl(b: Bytes, type: string): string {
  let s = "";
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return `data:${type};base64,${btoa(s)}`;
}

/** Makes a picture smaller, as WebP, or JPEG where the browser can't write that. Null when it can't be read. */
async function shrink(b: Bytes, type: string, side: number, quality: number): Promise<string | null> {
  if (typeof createImageBitmap !== "function") return dataUrl(b, type);
  let picture: ImageBitmap;
  try { picture = await createImageBitmap(new Blob([b], { type })); } catch { return null; }
  const { width, height } = fit(picture.width, picture.height, side), canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
  canvas.width = width; canvas.height = height;
  const written = async (as: string) => {
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff"; // behind see-through pictures, which JPEG would turn black
    if (as === "image/jpeg") ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(picture, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, as, quality));
    return blob?.type === as ? dataUrl(new Uint8Array(await blob.arrayBuffer()), as) : null;
  };
  const out = await written("image/webp") ?? await written("image/jpeg");
  picture.close();
  return out;
}

/** A drawing that is written into the page itself (SVG), as a picture; "" when it is a big one. */
export function drawing(svg: Element): string {
  const b = new TextEncoder().encode(new XMLSerializer().serializeToString(svg)), { width, height } = fit(...svgSize(b));
  const said = svg.getAttribute("aria-label") || svg.querySelector("title")?.textContent || "";
  return b.length < SMALL * 1.5 ? `<img data-asset="" src="${dataUrl(b, "image/svg+xml")}" alt="${escAttr(said.trim())}" width="${width}" height="${height}">` : "";
}

/** The book's cover as a small picture for the library ("" when it can't be made). */
export async function coverOf(zip: Source, path: string): Promise<string> {
  try {
    const b = await zip.bytes(path), type = typeOf(b);
    if (!type) return "";
    if (type === "image/svg+xml") return b.length < SMALL ? dataUrl(b, type) : "";
    return (await shrink(b, type, COVER_SIDE, 0.72)) ?? "";
  } catch { return ""; }
}

export interface Pictures {
  /** An <img> for a file in the archive, with room for its size, or "" when browsers can't show it. `side` is the most it should measure. */
  tag(path: string, alt: string, side?: number): Promise<string>;
  /** How many couldn't be shown. */
  lost(): number;
  /** Puts the pictures into the finished HTML as far as there is room. `left` is how many stay in the original file. */
  fill(html: string, text: string, work: Work): Promise<{ html: string; left: number }>;
}

export const PICTURES = /<img(?: [\w-]+(?:="[^"]*")?)*>/g;
const pathOf = (tag: string) => (/ data-asset="([^"]*)"/.exec(tag)?.[1] ?? "").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Where pictures come from: an archive, or anything else that has them by name. */
export type Source = Pick<Zip, "bytes">;

export function picturesIn(zip: Source): Pictures {
  const known = new Map<string, Size | null>();
  const look = async (path: string): Promise<Size | null> => {
    if (!known.has(path)) {
      let size: Size | null = null;
      try { size = sizeOf(await zip.bytes(path, 65_536)) ?? await measured(await zip.bytes(path)); } catch { /* missing or broken: left out */ }
      known.set(path, size);
    }
    return known.get(path) ?? null;
  };
  /** One picture ready to go inside the item, or null when it has to stay in the file. */
  const ready = async (path: string, { type, width, height }: Size): Promise<string | null> => {
    const b = await zip.bytes(path);
    if (b.length <= (type === "image/svg+xml" ? SMALL * 1.5 : SMALL) && Math.max(width, height) <= SIDE * 1.2) return dataUrl(b, type);
    if (type === "image/svg+xml") return null;
    const small = await shrink(b, type, SIDE, 0.75);
    return small && small.length > b.length * 1.34 && Math.max(width, height) <= SIDE ? dataUrl(b, type) : small;
  };
  return {
    async tag(path, alt, side) {
      const size = await look(path);
      if (!size) return "";
      const { width, height } = fit(size.width, size.height, Math.min(SIDE, side || SIDE));
      return `<img data-asset="${escAttr(path)}" alt="${escAttr(alt)}" width="${width}" height="${height}">`;
    },
    lost: () => [...known.values()].filter((s) => !s).length,
    async fill(html, text, work) {
      const uses = new Map<string, number>();
      for (const [tag] of html.matchAll(PICTURES)) { const p = pathOf(tag); if (p) uses.set(p, (uses.get(p) ?? 0) + 1); }
      if (!uses.size) return { html, left: 0 };
      const inside = new Map<string, string>();
      let room = Math.min(ROOM, PACKED - PER_BYTE * new Blob([html, text]).size), tried = 0, missed = 0;
      for (const [path, times] of uses) {
        if (room < SMALL || missed > 3) break;
        work.say(`Picture ${++tried} of ${uses.size}`, tried, uses.size);
        await work.step();
        const src = await ready(path, known.get(path)!).catch(() => null);
        if (!src || src.length * times > room) { missed++; continue; }
        missed = 0;
        inside.set(path, src);
        room -= src.length * times;
      }
      const out = html.replace(PICTURES, (tag) => { const src = inside.get(pathOf(tag)); return src ? tag.replace("<img", () => `<img src="${src}"`) : tag; });
      return { html: out, left: uses.size - inside.size };
    },
  };
}

/** For kinds whose first bytes don't tell (AVIF, an odd JPEG): the browser opens it once to see. */
async function measured(b: Bytes): Promise<Size | null> {
  const type = typeOf(b);
  if (!type || typeof createImageBitmap !== "function") return null;
  const p = await createImageBitmap(new Blob([b], { type }));
  const size = { type, width: p.width, height: p.height };
  p.close();
  return size;
}
