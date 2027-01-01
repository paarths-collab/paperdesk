// Where each sentence of an added recording is. It is worked out a part at a time (the chapters that the same files
// read), when that part is first listened to, and kept.
import { align, FRAME, loudness, weightOf, type Fixed, type Line } from "../../lib/audio/align";
import { readAudio } from "../../lib/audio/files";
import { sentences } from "../../lib/sentences";
import type { Chapter } from "./chapters";
import { loadSpans, saveSpans, soundOf, type AudioSet, type Span, type Stretch } from "./store";

export interface Part { key: string; start: number; end: number; segs: Stretch[] }

/** The chapters that are read together, with the stretches of sound that read them. */
export function partsOf(set: AudioSet, chapters: Chapter[]): Part[] {
  const parts: Part[] = [];
  set.stretches.forEach((s, i) => {
    const r = set.reads[i];
    if (!r?.count || !chapters[r.chapter]) return;
    const start = chapters[r.chapter].start, end = chapters[Math.min(chapters.length, r.chapter + r.count) - 1].end, last = parts[parts.length - 1];
    if (last && last.start === start && last.end === end) last.segs.push(s);
    else parts.push({ key: "", start, end, segs: [s] });
  });
  // The key names the sound as well as the text, so that places aren't taken over when the matching changes.
  for (const p of parts) p.key = `part:${set.stamp}:${p.start}-${p.end}:${p.segs.map((s) => `${s.file}.${Math.round(s.t0)}`).join(",")}`;
  return parts;
}

/** The text of the page as the reader reads it aloud. */
export interface Page { lang: string; blocks: Element[]; offsetOf(node: Node, offset: number): number }

export function linesOf(page: Page, start: number, end: number): Line[] {
  const out: Line[] = [];
  for (const block of page.blocks) {
    const at = page.offsetOf(block, 0);
    if (at < start || at >= end) continue;
    const text = block.textContent ?? "", list = sentences(text, page.lang);
    list.forEach(([a, b], i) => out.push({ start: at + a, end: at + b, weight: weightOf(text.slice(a, b)), last: i === list.length - 1 }));
  }
  return out;
}

/** One channel of a piece of sound, at a low rate. */
export type Decode = (piece: Blob) => Promise<{ samples: Float32Array; rate: number }>;
const RATE = 8000;
export const decodeHere: Decode = async (piece) => {
  const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await piece.arrayBuffer());
  const samples = sound.getChannelData(0).slice();
  for (let c = 1; c < sound.numberOfChannels; c++) sound.getChannelData(c).forEach((v, i) => { samples[i] = (samples[i] + v) / 2; });
  return { samples, rate: sound.sampleRate };
};

/** How loud each moment of the stretches is, one after the other. Only a few minutes are unpacked at a time. */
async function loudnessOf(docId: string, set: AudioSet, segs: Stretch[], decode: Decode, progress: (share: number) => void): Promise<Float32Array> {
  const lengths = segs.map((s) => Math.round((s.t1 - s.t0) / FRAME)), total = lengths.reduce((a, b) => a + b, 0);
  // Silence where a piece can't be read.
  const db = new Float32Array(total).fill(-100);
  let at = 0;
  for (const [i, seg] of segs.entries()) {
    const file = await soundOf(docId, set, seg.file), info = file && (await readAudio(file));
    if (!info) throw new Error("A file of this recording is missing or can’t be read.");
    for (const chunk of info.chunks(180)) {
      if (chunk.t1 <= seg.t0 || chunk.t0 >= seg.t1) continue;
      const { samples, rate } = await decode(await chunk.blob()).catch(() => { throw new Error("This browser can’t unpack this recording. An MP3 copy of it would work."); });
      const values = loudness(samples, rate), shift = Math.round((chunk.t0 - seg.t0) / FRAME);
      for (let f = Math.max(0, -shift); f < values.length && f + shift < lengths[i]; f++) db[at + f + shift] = values[f];
      progress((at + Math.min(lengths[i], shift + values.length)) / total);
    }
    at += lengths[i];
  }
  return db;
}

/** A moment of the stretches laid end to end, as a file and a time in it. */
function inFile(segs: Stretch[], at: number): { seg: Stretch; time: number } {
  let passed = 0;
  for (const seg of segs) {
    const length = seg.t1 - seg.t0;
    if (at < passed + length - 0.01) return { seg, time: seg.t0 + at - passed };
    passed += length;
  }
  return { seg: segs[segs.length - 1], time: segs[segs.length - 1].t1 };
}
/** The other way round: null when that time of that file isn't among them. */
export function onTimeline(segs: Stretch[], file: number, time: number): number | null {
  let passed = 0;
  for (const s of segs) {
    if (s.file === file && time >= s.t0 - 0.5 && time <= s.t1 + 0.5) return passed + time - s.t0;
    passed += s.t1 - s.t0;
  }
  return null;
}

const measured = new Map<string, Float32Array>();
export interface Making { docId: string; set: AudioSet; part: Part; page: Page; decode?: Decode; progress?(share: number): void }

async function work({ docId, set, part, page, decode = decodeHere, progress = () => {} }: Making, fixed: Fixed[]): Promise<Span[]> {
  const id = `${docId}:${part.key}`;
  let db = measured.get(id);
  if (!db) {
    db = await loudnessOf(docId, set, part.segs, decode, (s) => progress(s * 0.8));
    measured.clear();
    measured.set(id, db);
  }
  const lines = linesOf(page, part.start, part.end);
  const timed = await align(lines, db, { fixed, progress: (s) => progress(0.8 + s * 0.2) });
  const spans = timed.map(({ start, end, from, to, sure }) => {
    const a = inFile(part.segs, from), b = inFile(part.segs, to);
    return { start, end, file: a.seg.file, from: a.time, to: b.seg === a.seg ? Math.max(a.time, b.time) : a.seg.t1, sure };
  });
  await saveSpans(docId, part.key, spans, fixed);
  ready.set(id, spans);
  return spans;
}

/** Asked for at every sentence, so those in use are held. */
const ready = new Map<string, Span[]>();
const running = new Map<string, Promise<Span[]>>();
/** The places of one part's sentences: those kept, else worked out now (once, however often it is asked). */
export function spansFor(making: Making): Promise<Span[]> {
  const id = `${making.docId}:${making.part.key}`, had = ready.get(id);
  if (had) return Promise.resolve(had);
  let job = running.get(id);
  if (!job) {
    job = loadSpans(making.docId, making.part.key).then((kept) => { if (kept) ready.set(id, kept.spans); return kept?.spans ?? work(making, []); }).finally(() => running.delete(id));
    running.set(id, job);
  }
  return job;
}

/** The person heard the sentence at `offset` at this time of this file: everything around it is worked out again. */
export async function fix(making: Making, offset: number, file: number, time: number): Promise<{ spans: Span[]; start: number } | null> {
  const lines = linesOf(making.page, making.part.start, making.part.end), line = lines.findIndex((l) => l.end > offset), at = onTimeline(making.part.segs, file, time);
  if (line < 0 || at === null) return null;
  const had = (await loadSpans(making.docId, making.part.key))?.fixed ?? [];
  // A newer word about the same stretch takes the place of an older one that disagrees with it.
  const agree = had.filter((f) => f.line !== line && f.line < line === f.at < at);
  return { spans: await work(making, [...agree, { line, at }]), start: lines[line].start };
}
