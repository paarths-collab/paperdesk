// What is inside a sound file, worked out from its bytes: how long it is, its chapter marks, and how to cut it into
// pieces that can each be decoded on their own, so that a long recording is never in memory as a whole. MP3, WAV,
// OGG and M4A/M4B. Nothing here decodes sound.

export interface Chapter { title: string; start: number }
/** A stretch of the file, from `t0` to `t1` seconds, as a little sound file of its own. */
export interface Chunk { t0: number; t1: number; blob(): Promise<Blob> }
export interface AudioInfo {
  seconds: number;
  chapters: Chapter[];
  chunks(seconds: number): Chunk[];
}

export const AUDIO_NAME = /\.(mp3|m4a|m4b|mp4|aac|ogg|oga|opus|wav)$/i;
export const typeOf = (name: string): string =>
  /\.mp3$/i.test(name) ? "audio/mpeg" : /\.wav$/i.test(name) ? "audio/wav" : /\.(ogg|oga|opus)$/i.test(name) ? "audio/ogg" : "audio/mp4";

type Bytes = Uint8Array<ArrayBuffer>;
const read = async (b: Blob, from: number, to: number): Promise<Bytes> => new Uint8Array(await b.slice(from, to).arrayBuffer());
const view = (b: Bytes) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const ascii = (b: Bytes, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const text = (b: Bytes) => {
  // ID3 and MP4 both use UTF-8 or UTF-16 with a mark.
  const utf16 = (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff);
  return new TextDecoder(utf16 ? (b[0] === 0xff ? "utf-16le" : "utf-16be") : "utf-8").decode(utf16 ? b.subarray(2) : b).replace(/\0.*$/s, "").trim();
};

/** A place in the file where a piece may start. */
interface Mark { at: number; t: number }

/** Groups places into pieces of about `seconds` each. */
function group(marks: Mark[], end: Mark, seconds: number): [Mark, Mark][] {
  const out: [Mark, Mark][] = [];
  let from = marks[0];
  for (const m of marks) if (from && m.t - from.t >= seconds) { out.push([from, m]); from = m; }
  if (from && end.at > from.at) out.push([from, end]);
  return out;
}

// ── MP3 ──
const KBPS = [
  [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], // MPEG 1, layer III
  [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], // MPEG 2 and 2.5
];
const HZ: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** The frame that starts at `i`: how many bytes and seconds it has. Null when there is none. */
export function mp3Frame(b: Uint8Array, i: number): { size: number; seconds: number } | null {
  if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const version = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, kbps = b[i + 2] >> 4, hz = HZ[version]?.[(b[i + 2] >> 2) & 3];
  const rate = KBPS[version === 3 ? 0 : 1][kbps];
  if (layer !== 1 || !rate || !hz) return null;
  const samples = version === 3 ? 1152 : 576;
  return { size: Math.floor((samples / 8) * ((rate * 1000) / hz)) + ((b[i + 2] >> 1) & 1), seconds: samples / hz };
}

const syncsafe = (b: Bytes, at: number) => ((b[at] & 127) << 21) | ((b[at + 1] & 127) << 14) | ((b[at + 2] & 127) << 7) | (b[at + 3] & 127);

/** Chapter marks in an ID3 tag (CHAP frames). */
export function id3Chapters(tag: Bytes): Chapter[] {
  const out: Chapter[] = [], version = tag[3], v = view(tag);
  const sizeAt = (b: Bytes, at: number) => (version === 4 ? syncsafe(b, at) : view(b).getUint32(at));
  for (let i = 10; i + 10 <= tag.length;) {
    const id = ascii(tag, i, 4), size = sizeAt(tag, i + 4);
    if (!/^[A-Z0-9]{4}$/.test(id) || size <= 0 || i + 10 + size > tag.length) break;
    if (id === "CHAP") {
      const end = i + 10 + size;
      let at = i + 10;
      while (at < end && tag[at]) at++;
      const start = v.getUint32(at + 1) / 1000;
      let title = "";
      // Frames within the frame: the chapter's name is in one of them.
      for (let j = at + 17; j + 10 <= end;) {
        const n = sizeAt(tag, j + 4);
        if (n <= 0 || j + 10 + n > end) break;
        if (ascii(tag, j, 4) === "TIT2") {
          const enc = tag[j + 10], body = tag.subarray(j + 11, j + 10 + n);
          title = enc === 0 ? new TextDecoder("windows-1252").decode(body).replace(/\0.*$/s, "") : text(body);
        }
        j += 10 + n;
      }
      out.push({ title, start });
    }
    i += 10 + size;
  }
  return out.sort((a, b) => a.start - b.start);
}

async function mp3(file: Blob): Promise<AudioInfo | null> {
  const head = await read(file, 0, 10);
  let from = 0, chapters: Chapter[] = [];
  if (ascii(head, 0, 3) === "ID3") {
    from = 10 + syncsafe(head, 6);
    chapters = id3Chapters(await read(file, 0, Math.min(from, 2_000_000)));
  }
  const marks: Mark[] = [], STEP = 1 << 20;
  let t = 0, at = from, end = from, found = 0;
  while (at + 4 <= file.size) {
    const b = await read(file, at, at + STEP);
    let i = 0;
    while (i + 4 <= b.length) {
      const f = mp3Frame(b, i);
      // Something that only looks like a frame isn't followed by another one.
      if (!f || (!found && i + f.size + 4 <= b.length && !mp3Frame(b, i + f.size))) { i++; continue; }
      if (!marks.length || t - marks[marks.length - 1].t >= 5) marks.push({ at: at + i, t });
      t += f.seconds; found++; i += f.size;
      end = at + i;
    }
    if (b.length < STEP) break;
    at += i;
  }
  if (found < 3) return null;
  const last = { at: Math.min(end, file.size), t };
  return { seconds: t, chapters, chunks: (s) => group(marks, last, s).map(([a, z]) => ({ t0: a.t, t1: z.t, blob: async () => file.slice(a.at, z.at, "audio/mpeg") })) };
}

// ── WAV ──
async function wav(file: Blob): Promise<AudioInfo | null> {
  let rate = 0, align = 0, fmt: Bytes | null = null, data = 0, size = 0;
  for (let at = 12; at + 8 <= file.size;) {
    const h = await read(file, at, at + 8), n = view(h).getUint32(4, true), id = ascii(h, 0, 4);
    if (id === "fmt ") {
      fmt = await read(file, at, at + 8 + n);
      rate = view(fmt).getUint32(16, true); align = view(fmt).getUint16(20, true);
    } else if (id === "data") { data = at + 8; size = Math.min(n || file.size, file.size - data); break; }
    at += 8 + n + (n & 1);
  }
  if (!fmt || !rate || !align || !size) return null;
  const seconds = size / rate, head = fmt;
  const piece = (a: number, z: number) => {
    const h = new Uint8Array(12 + head.length + 8), v = view(h);
    h.set([82, 73, 70, 70]); v.setUint32(4, h.length - 8 + z - a, true); h.set([87, 65, 86, 69], 8);
    h.set(head, 12); h.set([100, 97, 116, 97], 12 + head.length); v.setUint32(16 + head.length, z - a, true);
    return new Blob([h, file.slice(data + a, data + z)], { type: "audio/wav" });
  };
  return {
    seconds, chapters: [],
    chunks(s) {
      const step = Math.max(align, Math.floor((s * rate) / align) * align), out: Chunk[] = [];
      for (let a = 0; a < size; a += step) { const z = Math.min(size, a + step); out.push({ t0: a / rate, t1: z / rate, blob: async () => piece(a, z) }); }
      return out;
    },
  };
}

// ── OGG (Vorbis, Opus) ──
async function ogg(file: Blob): Promise<AudioInfo | null> {
  const marks: Mark[] = [], STEP = 1 << 20;
  let at = 0, rate = 0, head = 0, t = 0;
  while (at + 27 <= file.size) {
    const b = await read(file, at, at + STEP);
    let i = 0;
    while (i + 27 <= b.length) {
      if (ascii(b, i, 4) !== "OggS") { i++; continue; }
      const segments = b[i + 26];
      if (i + 27 + segments > b.length) break;
      let size = 27 + segments;
      for (let s = 0; s < segments; s++) size += b[i + 27 + s];
      if (i + size > b.length && b.length === STEP) break;
      const v = view(b), low = v.getUint32(i + 6, true), high = v.getInt32(i + 10, true), granule = high < 0 ? -1 : high * 2 ** 32 + low;
      const body = i + 27 + segments;
      if (!rate) {
        if (ascii(b, body, 8) === "OpusHead") rate = 48000;
        else if (ascii(b, body + 1, 6) === "vorbis") rate = v.getUint32(body + 12, true);
      }
      // The first pages, before any sound, say how the rest is to be decoded.
      if (granule === 0 && !t) head = at + i + size;
      else if (rate) {
        if (!marks.length || t - marks[marks.length - 1].t >= 5) marks.push({ at: at + i, t });
        if (granule > 0) t = granule / rate;
      }
      i += size;
    }
    if (b.length < STEP || !i) break;
    at += i;
  }
  if (!rate || !marks.length) return null;
  const last = { at: file.size, t };
  return { seconds: t, chapters: [], chunks: (s) => group(marks, last, s).map(([a, z]) => ({ t0: a.t, t1: z.t, blob: async () => new Blob([file.slice(0, head), file.slice(a.at, z.at)], { type: "audio/ogg" }) })) };
}

// ── M4A, M4B ──
interface Box { type: string; body: Bytes }
function boxes(b: Bytes): Box[] {
  const out: Box[] = [], v = view(b);
  for (let i = 0; i + 8 <= b.length;) {
    let size = v.getUint32(i), skip = 8;
    if (size === 1 && i + 16 <= b.length) { size = v.getUint32(i + 8) * 2 ** 32 + v.getUint32(i + 12); skip = 16; }
    if (size === 0) size = b.length - i;
    if (size < skip || i + size > b.length) break;
    out.push({ type: ascii(b, i + 4, 4), body: b.subarray(i + skip, i + size) as Bytes });
    i += size;
  }
  return out;
}
const child = (b: Bytes | undefined, ...path: string[]): Bytes | undefined => path.reduce<Bytes | undefined>((x, type) => x && boxes(x).find((y) => y.type === type)?.body, b);

/** Where each sample of a track lies, how long it is and when it begins. */
function samplesOf(stbl: Bytes, scale: number): { at: number[]; size: number[]; t: number[] } {
  const stsz = child(stbl, "stsz")!, stsc = child(stbl, "stsc")!, stco = child(stbl, "stco"), co64 = child(stbl, "co64"), stts = child(stbl, "stts")!;
  const zs = view(stsz), count = zs.getUint32(8), one = zs.getUint32(4);
  const size = Array.from({ length: count }, (_, i) => one || zs.getUint32(12 + 4 * i));
  const cv = view((stco ?? co64)!), chunks = cv.getUint32(4), offset = (i: number) => (stco ? cv.getUint32(8 + 4 * i) : cv.getUint32(8 + 8 * i) * 2 ** 32 + cv.getUint32(12 + 8 * i));
  const sv = view(stsc), runs = Array.from({ length: sv.getUint32(4) }, (_, i) => ({ first: sv.getUint32(8 + 12 * i) - 1, per: sv.getUint32(12 + 12 * i) }));
  const at: number[] = [], t: number[] = [];
  for (let c = 0, run = 0; c < chunks && at.length < count; c++) {
    while (runs[run + 1] && runs[run + 1].first <= c) run++;
    for (let k = 0, p = offset(c); k < runs[run].per && at.length < count; k++) { at.push(p); p += size[at.length - 1]; }
  }
  const tv = view(stts);
  for (let i = 0, clock = 0; i < tv.getUint32(4); i++) {
    const n = tv.getUint32(8 + 8 * i), d = tv.getUint32(12 + 8 * i);
    for (let k = 0; k < n && t.length < count; k++) { t.push(clock / scale); clock += d; }
  }
  return { at, size, t };
}

/** The setting of an AAC stream, from the "esds" box: kind, sampling index and channels. */
function aacConfig(stsd: Bytes): [number, number, number] | null {
  for (let i = 8; i + 8 < stsd.length; i++) {
    if (ascii(stsd, i, 4) !== "esds") continue;
    // Descriptors: a tag, a length in up to four bytes, then the body. The one with tag 5 is the config.
    for (let j = i + 8; j + 4 < stsd.length; j++) {
      if (stsd[j] !== 5) continue;
      let k = j + 1;
      while (stsd[k] & 0x80) k++;
      const a = stsd[k + 1], b = stsd[k + 2], kind = a >> 3, hz = ((a & 7) << 1) | (b >> 7), channels = (b >> 3) & 15;
      if (kind && hz < 13 && channels) return [kind, hz, channels];
    }
  }
  return null;
}

/** The header that makes a bare AAC frame playable by itself (ADTS). */
function adts([kind, hz, channels]: [number, number, number], length: number): number[] {
  const n = length + 7, profile = Math.min(kind, 4) - 1;
  return [0xff, 0xf1, (profile << 6) | (hz << 2) | (channels >> 2), ((channels & 3) << 6) | (n >> 11), (n >> 3) & 255, ((n & 7) << 5) | 0x1f, 0xfc];
}

async function mp4(file: Blob): Promise<AudioInfo | null> {
  let moov: Bytes | null = null;
  for (let at = 0; at + 8 <= file.size;) {
    const h = await read(file, at, at + 16), v = view(h);
    let size = v.getUint32(0), skip = 8;
    if (size === 1) { size = v.getUint32(8) * 2 ** 32 + v.getUint32(12); skip = 16; }
    if (size === 0) size = file.size - at;
    if (size < skip) break;
    if (ascii(h, 4, 4) === "moov") { moov = await read(file, at + skip, at + size); break; }
    at += size;
  }
  const mvhd = child(moov ?? undefined, "mvhd");
  if (!moov || !mvhd) return null;
  const m = view(mvhd), long = mvhd[0] === 1, seconds = long ? (m.getUint32(24) * 2 ** 32 + m.getUint32(28)) / m.getUint32(20) : m.getUint32(16) / m.getUint32(12);
  const tracks = boxes(moov).filter((b) => b.type === "trak").map(({ body }) => {
    const mdhd = child(body, "mdia", "mdhd")!, d = view(mdhd), id = child(body, "tkhd")!;
    return {
      id: view(id).getUint32(id[0] === 1 ? 20 : 12), kind: ascii(child(body, "mdia", "hdlr")!, 8, 4), scale: d.getUint32(mdhd[0] === 1 ? 20 : 12),
      stbl: child(body, "mdia", "minf", "stbl")!, chap: child(body, "tref", "chap"),
    };
  });
  const sound = tracks.find((t) => t.kind === "soun");
  if (!sound) return null;

  let chapters: Chapter[] = [];
  const chpl = child(moov, "udta", "chpl");
  if (chpl) {
    // Nero's list: a version, four unused bytes in the newer one, a count, then time (in 100 ns) and name.
    let at = chpl[0] ? 9 : 5;
    for (let n = chpl[at - 1]; n > 0 && at + 9 <= chpl.length; n--) {
      const v = view(chpl), start = (v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4)) / 1e7, length = chpl[at + 8];
      chapters.push({ title: text(chpl.subarray(at + 9, at + 9 + length) as Bytes), start });
      at += 9 + length;
    }
  }
  const list = sound.chap && tracks.find((t) => t.id === view(sound.chap!).getUint32(0));
  if (!chapters.length && list) {
    // QuickTime's way: a track of text, one sample for each chapter.
    const s = samplesOf(list.stbl, list.scale);
    for (let i = 0; i < s.at.length && i < 1000; i++) {
      const sample = await read(file, s.at[i], s.at[i] + s.size[i]);
      chapters.push({ title: text(sample.subarray(2, 2 + view(sample).getUint16(0)) as Bytes), start: s.t[i] });
    }
  }

  const config = aacConfig(child(sound.stbl, "stsd")!), s = samplesOf(sound.stbl, sound.scale);
  const whole: Chunk = { t0: 0, t1: seconds, blob: async () => file };
  return {
    seconds, chapters,
    chunks(length) {
      if (!config || !s.at.length) return [whole];
      const marks = s.t.map((t, i) => ({ at: i, t })).filter((x, i) => i === 0 || x.t - s.t[i - 1] >= 0);
      return group(marks, { at: s.at.length, t: seconds }, length).map(([a, z]) => ({
        t0: a.t, t1: z.t,
        async blob() {
          const from = s.at[a.at], to = s.at[z.at - 1] + s.size[z.at - 1], bytes = await read(file, from, to);
          let total = 0;
          for (let i = a.at; i < z.at; i++) total += s.size[i] + 7;
          const out = new Uint8Array(total);
          for (let i = a.at, p = 0; i < z.at; i++) {
            out.set(adts(config, s.size[i]), p);
            out.set(bytes.subarray(s.at[i] - from, s.at[i] - from + s.size[i]), p + 7);
            p += s.size[i] + 7;
          }
          return new Blob([out], { type: "audio/aac" });
        },
      }));
    },
  };
}

/** Reads a sound file's outline. Null when it isn't a kind that is understood, or is damaged. */
export async function readAudio(file: Blob): Promise<AudioInfo | null> {
  try {
    const head = await read(file, 0, 12);
    if (ascii(head, 0, 4) === "RIFF" && ascii(head, 8, 4) === "WAVE") return await wav(file);
    if (ascii(head, 0, 4) === "OggS") return await ogg(file);
    if (ascii(head, 4, 4) === "ftyp") return await mp4(file);
    return await mp3(file);
  } catch { return null; }
}
