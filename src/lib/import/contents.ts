// The list of contents that a book has inside its text. The app makes its own from the headings, so this one goes.
import type { Block } from "./blocks";
import { titleWords } from "./chapters";

const said = (b: Block) => b.kind !== "gap" && !!b.text;
const linksIn = (b: Block) => [...b.html.matchAll(/<a href="#([^"]+)">([\s\S]*?)<\/a>/g)].map((m) => ({ to: m[1], words: m[2].replace(/<[^>]*>/g, "") }));

/** Is this nothing but links to chapters? How many, or 0. The name of the chapter may stand beside a link that only has its number. */
function linesIn(b: Block, places: Set<string>, titles: Set<string>): number {
  const links = linksIn(b), hits = links.filter((l) => places.has(l.to) || titles.has(titleWords(l.words).join(" "))).length, words = links.reduce((n, l) => n + l.words.length, 0);
  const all = hits > links.length * 0.6 && words > b.text.length * 0.6, table = links.length > 3 && hits > links.length * 0.9 && b.kind === "whole" && b.text.length < links.length * 90;
  return all || table ? links.length : 0;
}

/** Takes out the book's own list of contents, with the heading above it. */
export function dropContents(blocks: Block[], places: Set<string>, titles: Set<string>): Block[] {
  const lists = blocks.map((b) => linesIn(b, places, titles));
  const out: Block[] = [];
  for (let i = 0; i < blocks.length; i++) {
    let end = i, links = 0;
    while (end < blocks.length && (lists[end] || !said(blocks[end]))) links += lists[end++];
    if (links < 4) { out.push(blocks[i]); continue; }
    const title = out.findLastIndex(said);
    if (title >= 0 && out[title].text.length < 40 && (out[title].kind === "h" || /^(table of )?contents?$/i.test(out[title].text))) out.splice(title);
    i = end - 1;
  }
  return out;
}
