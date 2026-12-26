// What is remembered about an item's recording. What reads what, and where each sentence is, are kept with the item
// and travel with it; the sound itself stays on this device.
import { getFile, getKept, keep, listKept, removeFiles, removeKept } from "../../lib/study";
import type { Chapter } from "../../lib/audio/files";
import type { Reads } from "../../lib/audio/match";

export const KIND = "audio";

/** A sound file. `entry`: its name inside the book's own file. */
export interface AudioFile { name: string; seconds: number; chapters: Chapter[]; entry?: string }
/** A file, or a chapter of one. */
export interface Stretch { file: number; t0: number; t1: number; name: string }
export interface AudioSet {
  /** "book": the book brought its own narration; "own": a recording that was added. */
  from: "book" | "own";
  /** Switched off: the device's voice reads. */
  off: boolean;
  /** Changes with every new recording or new matching, so that old places aren't used for it. */
  stamp: number;
  files: AudioFile[];
  stretches: Stretch[];
  /** Which chapters each stretch reads (lib/audio/match.ts). */
  reads: Reads[];
}
/** Words from `start` to `end` of the text are heard from `from` to `to` seconds of a file. */
export interface Span { start: number; end: number; file: number; from: number; to: number; sure: boolean }

export const fileId = (docId: string, stamp: number, i: number) => `audio:${docId}:${stamp}:${i}`;
export const loadSet = async (docId: string): Promise<AudioSet | null> => (await getKept<AudioSet>(docId, KIND, "set"))?.data ?? null;
export const saveSet = async (docId: string, set: AudioSet): Promise<void> => { await keep(docId, KIND, "set", set); };

/** Spans are kept as rows of numbers: a long book has thousands. */
const pack = (s: Span[]) => s.map((x) => [x.start, x.end, x.file, Math.round(x.from * 100) / 100, Math.round(x.to * 100) / 100, x.sure ? 1 : 0]);
const unpack = (rows: number[][]): Span[] => rows.map(([start, end, file, from, to, sure]) => ({ start, end, file, from, to, sure: !!sure }));

export interface Kept { spans: Span[]; fixed: { line: number; at: number }[] }
export async function loadSpans(docId: string, key: string): Promise<Kept | null> {
  const row = await getKept<{ spans: number[][]; fixed?: Kept["fixed"] }>(docId, KIND, key);
  return row ? { spans: unpack(row.data.spans), fixed: row.data.fixed ?? [] } : null;
}
export const saveSpans = async (docId: string, key: string, spans: Span[], fixed: Kept["fixed"] = []): Promise<void> => { await keep(docId, KIND, key, { spans: pack(spans), fixed }); };

/** Is the sound itself on this device? */
export async function soundHere(docId: string, set: AudioSet): Promise<boolean> {
  return !!(await getFile(set.from === "book" ? docId : fileId(docId, set.stamp, 0)));
}

/** A file of the recording, or null when it isn't here or can't be had from the book. */
export async function soundOf(docId: string, set: AudioSet, i: number): Promise<Blob | null> {
  const file = set.files[i];
  if (!file) return null;
  if (!file.entry) return (await getFile(fileId(docId, set.stamp, i)))?.blob ?? null;
  const book = await getFile(docId);
  if (!book) return null;
  const [{ openZip }, { typeOf }] = await Promise.all([import("../../lib/import/zip"), import("../../lib/audio/files")]);
  try {
    const zip = await openZip(book.blob);
    return zip.find(file.entry) ? new Blob([await zip.bytes(file.entry)], { type: typeOf(file.entry) }) : null;
  } catch { return null; }
}

/** Forgets the places that were worked out (not what reads what). */
export async function forgetSpans(docId: string): Promise<void> {
  for (const row of await listKept(docId, KIND)) if (row.key !== "set") await removeKept(row.id);
}
/** Takes the recording away: its files, and everything worked out from it. */
export async function removeRecording(docId: string): Promise<void> {
  await removeFiles(`audio:${docId}:`);
  for (const row of await listKept(docId, KIND)) await removeKept(row.id);
}
