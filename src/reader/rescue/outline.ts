// A drawing without AI: the title of the part in the middle, and around it the sentences that say the most, those about
// something the text keeps coming back to under that word. All of it is the text's own words.
import { keySentences } from "../../lib/gist";
import { sentences, words } from "../../lib/sentences";
import type { Drawing } from "./arrange";
import { holds, strongTerms } from "./pieces";

const MOST = 5, LONG = 150;

/** A sentence no longer than fits a box, cut where it can take a breath. */
export function short(sentence: string, max = LONG): string {
  const s = sentence.replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max), at = Math.max(cut.lastIndexOf(", "), cut.lastIndexOf("; "), cut.lastIndexOf(": "), cut.lastIndexOf(" – "));
  return `${cut.slice(0, at > max * 0.5 ? at : cut.lastIndexOf(" ") > 0 ? cut.lastIndexOf(" ") : max).trimEnd()}…`;
}

/** `text` has a paragraph on each line. Null when there is too little in it. */
export function outline(title: string, text: string, lang?: string): Drawing | null {
  const all = [...text.matchAll(/[^\n]+/g)].flatMap((l) => sentences(l[0], lang).map(([a, b]) => l[0].slice(a, b))).filter((s) => words(s, lang).length > 2);
  const key = keySentences(text, MOST, lang).map(([a, b]) => text.slice(a, b)), found: { term: string; said: string }[] = [];
  const add = (term: string, said: string | undefined) => { if (said && found.length < MOST && !found.some((f) => f.said === said)) found.push({ term, said }); };
  // What the text keeps coming back to, each with the sentence that says the most about it…
  const topics = strongTerms(text, 30, lang).filter((t) => all.filter((s) => holds(s, t)).length > 1);
  for (const t of topics.slice(0, MOST - 1)) add(t, [...key, ...all].find((s) => holds(s, t) && !found.some((f) => f.said === s)));
  // …then its other key sentences, and in a short text whatever is there.
  for (const s of [...key, ...all]) add("", s);
  if (found.length < 2) return null;
  const nodes = found.sort((a, b) => all.indexOf(a.said) - all.indexOf(b.said)).map(({ term, said }, i) => ({ id: `s${i}`, label: term.charAt(0).toUpperCase() + term.slice(1), note: short(said) }));
  return {
    kind: "map", title: "", says: "", nodes: [{ id: "title", label: title, note: "" }, ...nodes],
    links: nodes.map((n) => ({ from: "title", to: n.id, label: "" })),
  };
}
