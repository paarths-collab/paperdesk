// Looking up a word: what is asked, and where the answer is kept. The meaning that helps is the one it has in this
// sentence, so an answer belongs to the word in its place, not to the word alone.
import type { AiContext } from "../../lib/ai";
import type { DataOf } from "../../lib/aiTasks";
import { askOnce, known, readData, textKey } from "../../lib/once";
import { findQuote } from "../../lib/quotes";
import type { KitApi } from "../kit";
import { passageAt, plainPassage, sentenceOf, wordOf, type Passage } from "./make";

export type Definition = DataOf<"define">;

/** The language the person's browser is set to, named in English ("Hindi"), for a translation. */
export function ownLanguage(): string {
  const code = (typeof navigator === "undefined" ? "" : navigator.language) || "en";
  try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code.split("-")[0]) ?? "English"; } catch { return "English"; }
}

const keyFor = (p: Passage) => `${p.start}-${textKey([wordOf(p), sentenceOf(p), ownLanguage()].join("\n"))}`;

/** Asks what the word means in its sentence. The sentence goes as context, so the choice in Settings → Privacy holds. */
export function lookUp(docId: string, p: Passage, context: AiContext[], signal: AbortSignal, fresh?: boolean) {
  const language = ownLanguage(), word = wordOf(p);
  const prompt = `What does “${word}” mean${sentenceOf(p) === p.text ? "" : " in its sentence"}? If “${word}” isn’t ${language}, translate it into ${language}; otherwise leave the translation empty.`;
  return askOnce("define", { docId, key: keyFor(p) }, { prompt, context, signal }, fresh);
}

/** The answer from an earlier time, or undefined. */
export const lookedUp = (docId: string, p: Passage) => known<Definition>({ docId, kind: "define", key: keyFor(p) }, readData("define"));

/** What goes on a word card: the meaning, and the word in the person's own language when it was translated. */
export function meaningText(d: Definition): string {
  const meaning = (d.meaning || d.here).trim(), other = d.translation.trim();
  return other && meaning ? `${meaning} (${other})` : meaning || other;
}
/** The meaning of a word that was looked up here before ("" when it wasn't). */
export const knownMeaning = async (docId: string, p: Passage) => { const k = await lookedUp(docId, p); return k ? meaningText(k.data) : ""; };

/** A word someone typed, where it stands in the text: the place nearest to `near`, or the word alone when it isn't there. */
export function findWord(api: KitApi, word: string, near: number): Passage {
  const at = findQuote(api.text(), word, near);
  return at ? passageAt(api, at[0], at[1]) : plainPassage(word);
}
