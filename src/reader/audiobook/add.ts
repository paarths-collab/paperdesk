// Bringing sound in: files someone adds (also zipped, as LibriVox hands them out), and the narration a book brings
// with it. Loaded only when there is something to add or look into.
import { AUDIO_NAME, readAudio, typeOf } from "../../lib/audio/files";
import { matchChapters } from "../../lib/audio/match";
import { placeInText, readOverlays } from "../../lib/audio/overlay";
import { openZip } from "../../lib/import/zip";
import type { Doc } from "../../lib/types";
import { getFile, putFile } from "../../lib/study";
import type { Chapter } from "./chapters";
import { fileId, forgetSpans, loadSet, removeRecording, saveSet, saveSpans, type AudioFile, type AudioSet, type Span, type Stretch } from "./store";

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const ZIP = /\.zip$/i;

interface Found { name: string; get(): Promise<Blob> }
async function filesIn(picked: File[]): Promise<Found[]> {
  const out: Found[] = [];
  for (const file of picked) {
    if (!ZIP.test(file.name)) { out.push({ name: file.name, get: async () => file }); continue; }
    const names = (await openZip(file)).names.filter((n) => AUDIO_NAME.test(n) && !/(^|\/)(__MACOSX|\._)/.test(n));
    // Each is unpacked from a fresh reading of the zip, so that a long book stays within what one may unpack to.
    for (const name of names) out.push({ name: name.replace(/^.*\//, ""), get: async () => new Blob([await (await openZip(file)).bytes(name)], { type: typeOf(name) }) });
  }
  return out.sort((a, b) => natural.compare(a.name, b.name));
}

/** The stretches of the files: each chapter mark, or the whole file where there is none. */
export function stretchesOf(files: AudioFile[]): Stretch[] {
  return files.flatMap((f, file) => (f.chapters.length < 2
    ? [{ file, t0: 0, t1: f.seconds, name: f.name }]
    : f.chapters.map((c, i) => ({ file, t0: i ? c.start : 0, t1: f.chapters[i + 1]?.start ?? f.seconds, name: c.title || `${f.name}, ${i + 1}` })).filter((s) => s.t1 > s.t0)));
}

/** Keeps a recording with an item and matches it to the chapters. Returns what couldn't be used. */
export async function addRecording(docId: string, picked: File[], chapters: Chapter[], progress: (done: number, of: number) => void = () => {}): Promise<{ set: AudioSet; left: string[] }> {
  const found = await filesIn(picked).catch(() => { throw new Error("That zip couldn’t be opened. Unpack it and choose the sound files."); });
  const stamp = Date.now(), files: AudioFile[] = [], left: string[] = [];
  try {
    for (const [n, f] of found.entries()) {
      progress(n + 1, found.length);
      const blob = await f.get(), info = await readAudio(blob);
      if (!info || info.seconds < 0.5) { left.push(f.name); continue; }
      await putFile({ docId: fileId(docId, stamp, files.length), name: f.name, type: typeOf(f.name), blob });
      files.push({ name: f.name, seconds: info.seconds, chapters: info.chapters });
    }
  } catch (e) {
    throw new Error((e as Error)?.name === "QuotaExceededError" ? "There isn’t room on this device for this recording." : "The recording couldn’t be saved. Try again.");
  }
  if (!files.length) throw new Error("No sound that Paperdesk can read was in there. It takes MP3, M4A, M4B, OGG and WAV.");
  const stretches = stretchesOf(files), set: AudioSet = { from: "own", off: false, stamp, files, stretches, reads: matchChapters(stretches.map((s) => ({ name: s.name, seconds: s.t1 - s.t0 })), chapters) };
  await forgetSpans(docId);
  await saveSet(docId, set);
  return { set, left };
}

const looked = new Map<string, Promise<AudioSet | null>>();
/** A book's own narration, found in its file and written down the first time. `text`: the item's text. */
export function bookNarration(doc: Doc, text: () => string): Promise<AudioSet | null> {
  let found = looked.get(doc.id);
  if (!found) looked.set(doc.id, (found = look(doc, text).catch(() => null).then((set) => { if (!set) looked.delete(doc.id); return set; })));
  return found;
}
async function look(doc: Doc, text: () => string): Promise<AudioSet | null> {
  const had = await loadSet(doc.id);
  if (had) return had;
  const book = doc.extractor === "epub" ? await getFile(doc.id) : undefined;
  if (!book) return null;
  const narration = await readOverlays(await openZip(book.blob));
  if (!narration?.length) return null;
  const placed = placeInText(narration, text());
  if (!placed.length) return null;
  const zip = await openZip(book.blob), files: AudioFile[] = [], number = new Map<string, number>();
  for (const p of placed) {
    if (number.has(p.audio)) continue;
    number.set(p.audio, files.length);
    files.push({ name: p.audio.replace(/^.*\//, ""), seconds: 0, chapters: [], entry: zip.find(p.audio) || p.audio });
  }
  // A piece without an end runs to where the next one begins, or for about as long as its words take.
  const until = (p: (typeof placed)[number], next?: (typeof placed)[number]) =>
    Number.isFinite(p.end) ? p.end : next?.audio === p.audio && next.begin > p.begin ? next.begin : p.begin + Math.max(2, (p.stop - p.start) * 0.07);
  const spans: Span[] = placed.map((p, i) => ({ start: p.start, end: p.stop, file: number.get(p.audio)!, from: p.begin, to: until(p, placed[i + 1]), sure: true }));
  const set: AudioSet = { from: "book", off: false, stamp: 1, files, stretches: [], reads: [] };
  await removeRecording(doc.id);
  await saveSpans(doc.id, "book", spans);
  await saveSet(doc.id, set);
  return set;
}
