// One question to the library (or one comparison), from looking to answering. Explore and Home's chat both use it, so
// that the same things are sent and left out wherever it is asked.
import { noteToSend } from "../../lib/aiContext";
import { askLibrary, comparePassages, COMPARE, findPassages, otherWords, type Finding, type Found, type FindOptions } from "../../lib/libraryAsk";
import { docToText } from "../../lib/notesMarkdown";
import { question } from "../../lib/retrieve";
import type { AiModel } from "../../lib/types";
import { getSettings } from "../deps";
import { sendableNote } from "../notesAi";
import { keptAway } from "../NotesAiUi";

export interface Asked {
  q: string;
  finding: Finding;
  /** Other words that were looked for too. */
  also: string[];
  /** "" when there is none: AI wasn't used, or had nothing to answer from. */
  answer: string;
  by: string;
  /** The passages went to the AI. */
  sent: boolean;
  /** Only highlights and notes were used (Settings → Privacy). */
  marksOnly: boolean;
  cut?: true;
  /** Two items compared, with the words both use and those that had nothing to compare. */
  compare?: { ids: [string, string]; shared: string[]; missing: string[] };
}

export interface Running {
  q: string;
  ids?: [string, string];
  /** False: nothing is sent, the passages are the answer. */
  send: boolean;
  /** Left out: what the person chose in Settings, read at the moment of asking. */
  model?: AiModel;
  signal: AbortSignal;
  onLook?(done: number, of: number): void;
  /** The passages are found; the answer may still be on its way. */
  onFound?(asked: Asked): void;
  onText?(soFar: string): void;
}

export async function runAsk({ q, ids, send, model: chosen, signal, onLook, onFound, onText }: Running): Promise<Asked> {
  const { ai } = await getSettings(), model = chosen ?? ai.model, marksOnly = send && ai.share === "passage";
  const away = send ? await keptAway() : undefined;
  const also = send && !ids && model === "deeper" ? await otherWords(q, signal) : [];
  const opts: FindOptions = {
    forAi: send, marksOnly, signal, onProgress: onLook, away: away && ((id) => away.has(id)),
    fit: away && ((note) => noteToSend(note, away)),
    clean: away && ((note) => { const c = sendableNote(note.doc, note.title, away); return { title: c.title, text: docToText(c.doc), doc: c.doc }; }),
  };
  const compared = ids && (await comparePassages(ids, opts));
  const finding: Finding = compared ?? (await findPassages(question(q, { also }), opts));
  signal.throwIfAborted();
  const asked: Asked = { q: ids ? COMPARE : q, finding, also, answer: "", by: "", sent: false, marksOnly, ...(compared ? { compare: { ids: ids!, shared: compared.shared, missing: compared.missing } } : {}) };
  onFound?.(asked);
  // Nothing about it, or nothing to set beside the other: then there is nothing the AI could honestly answer from.
  if (!send || !finding.strong || compared?.missing.length) return asked;
  onFound?.({ ...asked, sent: true });
  const result = await askLibrary(asked.q, finding.passages, { model, signal }, onText);
  return { ...asked, sent: true, answer: result.text, by: result.modelName, ...(result.incomplete ? { cut: true as const } : {}) };
}

/** How many items (and notes of their own) some passages are from, each named once. */
export function itemsOf(passages: Found[]): { key: string; title: string; docId: string; noteId: string; passages: Found[] }[] {
  const out = new Map<string, ReturnType<typeof itemsOf>[number]>();
  for (const p of passages) {
    const key = p.docId || p.id;
    let item = out.get(key);
    if (!item) out.set(key, (item = { key, title: p.item || "Untitled", docId: p.docId, noteId: p.docId ? "" : p.id, passages: [] }));
    item.passages.push(p);
  }
  return [...out.values()];
}

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
export const sentLine = (passages: Found[]): string =>
  `${many(passages.length, "short passage")} from ${many(itemsOf(passages).length, "item")}`;
export const awayLine = (n: number, tense: "were" | "are"): string =>
  `${many(n, "item")} ${n === 1 ? "is" : "are"} kept away from AI and ${n === 1 ? (tense === "were" ? "wasn’t" : "won’t be") : tense === "were" ? "weren’t" : "won’t be"} used.`;
