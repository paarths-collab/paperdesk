// Practice with no cards, for someone who has marked things already: one press makes flashcards from what they marked.
// The reader makes them from the page as it is shown (reader/after); here there is no page, so each passage is found
// again in the item's saved words. The cards are the same ones, so the reader knows them and nothing is made twice.
import { useState, type ReactNode } from "react";
import { makeCards } from "../../reader/after/made";
import { plainPassage, type Passage } from "../../reader/after/make";
import { passageWords } from "../../lib/highlightWords";
import { meaningOf, type Meanings } from "../../lib/meanings";
import { quotePlaces } from "../../lib/quotes";
import { fold, type Place } from "../../lib/search";
import { sentences } from "../../lib/sentences";
import type { Doc, Highlight } from "../../lib/types";
import { allHighlights, getDoc, useLive } from "../deps";
import { messageFor } from "../errors";
import { toast } from "../toast";
import type { Shelf } from "./shelf";

/** How much text to each side shows what matters around a passage (as in the reader). */
const AROUND = 3000;
const squash = (s: string) => s.replace(/\s+/g, " ");

/** Letters only as they follow each other: the page a highlight was made on breaks its lines differently from the saved text. */
const bare = (s: string) => fold(s).replace(/\s+/g, "");
/** How many letters two stretches share, counted from where they begin. */
const shared = (a: string, b: string) => { let n = 0; while (n < a.length && a[n] === b[n]) n++; return n; };
const backwards = (s: string) => [...s].reverse().join("");
/** So many letters around a passage must be as they were, to tell it from the same words elsewhere. */
const TELLING = 8;

/**
 * Where a highlight's words are in the saved text: where the words that stood before and after them still stand, and the
 * place counted on the page only between equals. First as they were marked, which may be part of a word or written
 * without spaces around it, then forgiving what a copy changes. Null when it can't be told.
 */
function placeIn(text: string, h: Highlight): Place | null {
  const lead = Math.max(0, h.text.search(/[\p{L}\p{N}]/u)), before = backwards(bare(h.prefix ?? "")), after = bare(h.suffix ?? "");
  const nearestAlike = (places: Place[]) => {
    let best: Place | null = null, most = Math.min(TELLING, before.length + after.length), from = Infinity;
    for (const [a, b] of places) {
      const score = shared(backwards(bare(text.slice(Math.max(0, a - 200), a))), before) + shared(bare(text.slice(b, b + 200)), after), far = Math.abs(a - h.start);
      if (score > most || (score === most && far < from)) { best = [a, b]; most = score; from = far; }
    }
    return best;
  };
  const exact: Place[] = [];
  for (let i = h.text ? text.indexOf(h.text) : -1; i >= 0; i = text.indexOf(h.text, i + 1)) exact.push([i, i + h.text.length]);
  // The words alone are matched; the punctuation that was marked with them belongs to the place too.
  return nearestAlike(exact) ?? nearestAlike(quotePlaces(text, h.text).map(([a, b]): Place => (text.startsWith(h.text, a - lead) ? [a - lead, a - lead + h.text.length] : [a, b])));
}

/** A highlight with its sentence, found in the item's text; the words alone when they aren't in it any more. */
export function passageIn(doc: Pick<Doc, "text" | "lang">, h: Highlight): Passage {
  const { text } = doc, lang = doc.lang || "en", section = h.section ?? "";
  const at = placeIn(text, h);
  if (!at) return plainPassage(passageWords(h), section, lang);
  const [start, end] = at;
  /** The sentences of the paragraph around a place, and which of them has it. */
  const around = (place: number) => {
    const from = text.lastIndexOf("\n", place) + 1, to = text.indexOf("\n", place), all = sentences(text.slice(from, to < 0 ? text.length : to), lang).map(([a, b]) => [a + from, b + from]);
    return { all, i: all.findIndex(([, b]) => b > place) };
  };
  const first = around(start), last = around(end - 1), s0 = Math.min(start, first.all[first.i]?.[0] ?? start), s1 = Math.max(end, last.all[last.i]?.[1] ?? end);
  const said = (s?: number[]) => (s ? squash(text.slice(s[0], s[1])).trim() : "");
  return {
    start, end, section, lang, under: "", text: text.slice(start, end).split("\n").map((l) => squash(l).trim()).filter(Boolean).join("\n"),
    head: squash(text.slice(s0, start)).trimStart(), tail: squash(text.slice(end, s1)).trimEnd(),
    before: said(first.all[first.i - 1]), after: said(last.i < 0 ? undefined : last.all[last.i + 1]),
    about: `${text.slice(Math.max(0, start - AROUND), s0)}\n${text.slice(s1, end + AROUND)}`,
  };
}

/** Passages kept to be remembered. What was marked to clear up or to do is not a thing to learn. */
const worthACard = (h: Highlight, meanings: Meanings) => !["confusing", "action"].includes(meaningOf(h.color, meanings) ?? "");

/** `other` is what the page offers while nothing is marked yet. */
export function FromHighlights({ shelf, meanings, other, onMade }: { shelf: Shelf; meanings: Meanings; other: ReactNode; onMade(made: Highlight[]): void }) {
  const marked = useLive(async () => (await allHighlights()).filter((h) => worthACard(h, meanings)), [meanings], null);
  const [busy, setBusy] = useState(false);
  const from = marked?.filter((h) => shelf.items[h.docId]) ?? [];
  async function make() {
    setBusy(true);
    try {
      const done: Highlight[] = [];
      for (const docId of new Set(from.map((h) => h.docId))) {
        const doc = await getDoc(docId);
        if (!doc) continue;
        const does = (h: Highlight) => (meaningOf(h.color, meanings) === "word" ? "word" : "new");
        done.push(...await makeCards(from.filter((h) => h.docId === docId), (h) => ({ does: does(h), p: passageIn(doc, h) }), doc.title));
      }
      if (done.length) onMade(done);
      else toast("No flashcards could be made from these");
    } catch (e) { toast(`Not all flashcards could be made. ${messageFor(e)}`, true); }
    setBusy(false);
  }
  if (!from.length) return <>{other}</>;
  return <button className="btn primary pr-go" type="button" disabled={busy} onClick={() => void make()}>Make flashcards from your highlights</button>;
}
