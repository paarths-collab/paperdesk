// A word or a name in Wiktionary and Wikipedia, through Paperdesk's own server (worker/lookup.ts). Only the word goes:
// never the sentence, the item or anything about the person. What is found is kept with the item, so it is there offline.
import type { Lookup, Sense } from "../../worker/lookup";
import { isOnline } from "./online";
import { getKept, keep } from "./study";
import { apiFetch } from "./workspace";

export type { Sense };
export type Found = Extract<Lookup, { found: true }>;
export type What = "word" | "topic";

export const LICENCE = { name: "CC BY-SA 4.0", url: "https://creativecommons.org/licenses/by-sa/4.0/" };
const SOURCES = { wiktionary: "Wiktionary", wikipedia: "Wikipedia" } as const;
export const sourceName = (f: Found) => SOURCES[f.source];

/** Why nothing could be asked, in words for the person. */
export class NoLookup extends Error {}

// With its capitals: what is found for "Reading" (the town) says nothing about "reading".
const keyOf = (word: string, lang: string, what: What) => `${what}:${lang}:${word}`;
const isFound = (v: unknown): v is Found => {
  const f = v as Partial<{ found: boolean; source: string; url: string; word: string; senses: unknown; text: unknown }> | null;
  return !!f && f.found === true && typeof f.url === "string" && f.url.startsWith("https://") && typeof f.word === "string"
    && (f.source === "wikipedia" ? typeof f.text === "string" : Array.isArray(f.senses));
};

/** What was found for this item before, or undefined. */
export async function keptLookup(docId: string, word: string, lang: string, what: What): Promise<Found | undefined> {
  const data = (await getKept(docId, "lookup", keyOf(word, lang, what)))?.data;
  return isFound(data) ? data : undefined;
}

/** Asks, unless it is kept already. Null when there is no such entry. Throws NoLookup. */
export async function lookUpWord(docId: string, word: string, lang: string, what: What, signal?: AbortSignal): Promise<Found | null> {
  const old = await keptLookup(docId, word, lang, what).catch(() => undefined);
  if (old) return old;
  if (!isOnline()) throw new NoLookup("You’re offline, so the dictionary can’t be asked.");
  const res = await apiFetch(`/api/lookup?${new URLSearchParams({ word, lang, what })}`, { headers: { accept: "application/json" }, signal })
    .catch(() => { throw new NoLookup("The dictionary couldn’t be reached."); });
  const body = await res.json().catch(() => null) as { error?: unknown; found?: unknown } | null;
  if (!res.ok) throw new NoLookup(typeof body?.error === "string" ? body.error : "The dictionary couldn’t be reached.");
  if (body?.found === false) return null;
  if (!isFound(body)) throw new NoLookup("The dictionary couldn’t be reached.");
  // Under the entry's own spelling too, when only the capitals differ: "Run" found "run".
  const same = body.word.toLocaleLowerCase() === word.toLocaleLowerCase();
  for (const w of new Set([word, same ? body.word : word])) await keep(docId, "lookup", keyOf(w, lang, what), body).catch(() => {});
  return body;
}

const ARTICLE = /(?:^|\s)(a|an|the|this|that|these|those|my|your|his|her|its|our|their|some|any|no|one|of|with)\s*$/i;
const BEFORE_VERB = /(?:^|\s)(to|will|would|can|could|shall|should|may|might|must|i|you|we|they|he|she|it|not|don[’']t|doesn[’']t|didn[’']t)\s*$/i;
const BEFORE_ADJECTIVE = /(?:^|\s)(very|so|too|quite|rather|more|most|is|are|was|were|seems?|feels?|looks?)\s*$/i;
/** The part of speech a word most likely has after these words, or "" when it can't be told. English only. */
export function guessPos(word: string, head: string, tail: string): string {
  if (/ly$/i.test(word) && word.length > 4) return "adverb";
  if (BEFORE_VERB.test(head)) return "verb";
  if (ARTICLE.test(head)) return /^\s*\p{L}/u.test(tail) && !/^\s*(is|are|was|were|of|and|or|but|in|on|to|that)\b/i.test(tail) ? "" : "noun";
  return BEFORE_ADJECTIVE.test(head) ? "adjective" : "";
}
/** Up to three senses, the ones that fit the sentence first. */
export function bestSenses(senses: readonly Sense[], pos: string, most = 3): Sense[] {
  const fits = (s: Sense) => (pos && s.pos.toLowerCase() === pos ? 0 : 1);
  return [...senses].sort((a, b) => fits(a) - fits(b)).slice(0, most);
}

/** Is it a name or a subject, which an encyclopedia knows better than a dictionary? */
export function looksLikeName(word: string, head: string): boolean {
  const capital = /^\p{Lu}/u.test(word), inside = !!head.trim() && !/[.!?…]["'”’)\]]*\s*$/.test(head);
  return (capital && (inside || /\s\p{Lu}/u.test(word))) || word.trim().split(/\s+/).length >= 3;
}
