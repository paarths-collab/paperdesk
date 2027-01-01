// Paragraphs in another language, or in simpler words: what is asked, and where each paragraph's answer is kept. It is
// kept paragraph by paragraph under the paragraph's own words, so an edited text never gets another one's translation,
// and it is there offline and free the second time.
import { askData, type AiContext } from "./ai";
import { textKey } from "./once";
import { sentences } from "./sentences";
import { getKept, keep, listKept } from "./study";

export interface Language { name: string; code: string }
export const LANGUAGES: readonly Language[] = [
  ["Hindi", "hi"], ["Hinglish", "hi-Latn"], ["Marathi", "mr"], ["Bengali", "bn"], ["Tamil", "ta"], ["Telugu", "te"], ["Gujarati", "gu"], ["Urdu", "ur"],
  ["Spanish", "es"], ["French", "fr"], ["German", "de"], ["Portuguese", "pt"], ["Arabic", "ar"], ["Chinese", "zh"], ["Japanese", "ja"], ["English", "en"],
].map(([name, code]) => ({ name, code }));
/** The tag of a language, for its voice and its letters ("" for one that was typed in). */
export const codeOf = (name: string) => LANGUAGES.find((l) => l.name === name)?.code ?? "";

export type Target = { mode: "translate"; lang: string } | { mode: "simpler"; level: 1 | 2 };
export const targetKey = (t: Target) => (t.mode === "translate" ? `t:${t.lang.toLowerCase()}` : `s:${t.level}`);
export const targetName = (t: Target) => (t.mode === "translate" ? `${t.lang} translation` : t.level === 1 ? "Simpler words" : "Much simpler words");

export function promptFor(t: Target): string {
  if (t.mode === "translate") return `Translate each numbered paragraph into ${t.lang}.`;
  const how = t.level === 1 ? "in simpler words" : "much more simply, as for a twelve-year-old, with very short sentences and only everyday words";
  return `Don’t translate. Say each numbered paragraph again ${how}, in the language it is written in. Keep every fact, name and number.`;
}

/** As many go in one request, and as many letters. */
export const BATCH = 12, BATCH_CHARS = 4500;
/** A paragraph longer than this is sent in pieces of whole sentences. */
const PIECE = 4000;
export function piecesOf(text: string, lang?: string): string[] {
  if (text.length <= PIECE) return [text];
  const out: string[] = [];
  let from = 0, end = 0;
  for (const [, b] of sentences(text, lang)) {
    if (b - from > PIECE && end > from) { out.push(text.slice(from, end).trim()); from = end; }
    while (b - from > PIECE) { const cut = text.lastIndexOf(" ", from + PIECE); const at = cut > from ? cut : from + PIECE; out.push(text.slice(from, at).trim()); from = at; }
    end = b;
  }
  if (text.slice(from).trim()) out.push(text.slice(from).trim());
  return out;
}

/** The first of the waiting paragraphs that fit in one request (always at least one). */
export function batchOf<T extends { text: string }>(waiting: readonly T[]): T[] {
  const out: T[] = [];
  let size = 0;
  for (const p of waiting) {
    if (out.length && (out.length >= BATCH || size + p.text.length > BATCH_CHARS)) break;
    out.push(p); size += p.text.length;
  }
  return out;
}

/** How many requests a text takes by itself. */
export function answersFor(text: string): number {
  let waiting = piecesOf(text).map((t) => ({ text: t })), n = 0;
  for (; waiting.length; n++) waiting = waiting.slice(batchOf(waiting).length);
  return n;
}

/** The AI didn't give one answer for each paragraph, twice over. */
export class WrongParts extends Error {}
export const numbered = (parts: readonly string[]) => parts.map((p, i) => `[${i + 1}] ${p}`).join("\n\n");

/** So many requests one selection may take: about 8,000 words. */
export const MOST_ANSWERS = 10;
/** How many requests are still to be made for a text whose earlier pieces may have been kept. */
export async function answersLeft(docId: string, target: Target, text: string): Promise<number> {
  const pieces = piecesOf(text);
  let waiting: { text: string }[] = [], n = 0;
  for (const piece of pieces) if (pieces.length === 1 || !(await keptPart(docId, target, piece))) waiting.push({ text: piece });
  for (; waiting.length; n++) waiting = waiting.slice(batchOf(waiting).length);
  return n;
}

/** One answer for each paragraph, asked once more when the number is wrong. `context` builds what may be sent. A very long
 *  paragraph may take more than one request, so that nothing is cut off on the way. With `docId`, each piece of such a
 *  text is kept as it comes: when a later request fails, trying again goes on from there. */
export async function askParts(texts: readonly string[], target: Target, context: (quoted: string) => AiContext[], signal: AbortSignal, lang?: string, docId?: string): Promise<{ parts: string[]; by: string }> {
  const cut = texts.map((t) => piecesOf(t, lang)), all = cut.flat(), answers: string[] = [];
  const keeping = docId !== undefined && all.length > texts.length;
  let by = "", waiting: { text: string; at: number }[] = [];
  for (const [at, text] of all.entries()) {
    const old = keeping ? await keptPart(docId, target, text) : undefined;
    if (old) { answers[at] = old.text; by = old.by; } else waiting.push({ text, at });
  }
  while (waiting.length) {
    const batch = batchOf(waiting), some = batch.map((w) => w.text);
    waiting = waiting.slice(batch.length);
    for (let attempt = 0; ; attempt++) {
      const out = await askData("translate", { prompt: promptFor(target), context: context(numbered(some)), signal });
      if (out.data.parts.length === some.length && out.data.parts.every((p) => p.trim())) {
        by = out.by;
        batch.forEach((w, i) => { answers[w.at] = out.data.parts[i]; });
        if (keeping) await keepParts(docId, target, batch.map((w, i) => [w.text, out.data.parts[i]]), by).catch(() => {});
        break;
      }
      if (attempt) throw new WrongParts("The AI didn’t give an answer for each paragraph.");
    }
  }
  let n = 0;
  return { parts: cut.map((c) => answers.slice(n, (n += c.length)).map((p) => p.replace(/^\s*\[\d+\]\s*/, "").trim()).join(" ")), by };
}

/** So many paragraphs of one item are kept; after that new ones are shown but not stored. */
export const KEPT_MOST = 2000;
const keyOf = (target: Target, text: string) => `${targetKey(target)}:${textKey(text)}`;
export interface Kept { text: string; by: string }
export async function keptPart(docId: string, target: Target, text: string): Promise<Kept | undefined> {
  const row = await getKept<{ t?: unknown }>(docId, "translate", keyOf(target, text));
  return row && typeof row.data?.t === "string" ? { text: row.data.t, by: row.by } : undefined;
}
export async function keepParts(docId: string, target: Target, pairs: readonly [string, string][], by: string): Promise<void> {
  const room = KEPT_MOST - (await listKept(docId, "translate")).length;
  for (const [from, to] of pairs.slice(0, Math.max(0, room))) await keep(docId, "translate", keyOf(target, from), { t: to }, by);
}

/** What was picked for this item the last time. */
export interface Choice { lang?: string; level?: 1 | 2; show?: Show }
export type Show = "both" | "only" | "tap";
export const loadChoice = async (docId: string): Promise<Choice> => (await getKept<Choice>(docId, "translate", "choice"))?.data ?? {};
export const saveChoice = (docId: string, choice: Choice) => keep(docId, "translate", "choice", choice);

/** Has the browser's own page translation changed the words? Places in the text would then be wrong. */
export function translatedByBrowser(root: Element): boolean {
  const html = root.ownerDocument.documentElement.classList;
  return html.contains("translated-ltr") || html.contains("translated-rtl") || !!root.querySelector("font[style*='vertical-align'], [_msttexthash]");
}
