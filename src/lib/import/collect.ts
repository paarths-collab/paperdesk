// Every converter hands its paragraphs, headings and lists to this, one block at a time. A stretch of them at once is
// cleaned (sanitizeArticle) and counted, and the page gets a turn in between.
import { sanitizeArticle } from "../extract/sanitize";
import { countWords, textOfHtml } from "../extract/text";
import type { ExtractResult } from "../types";
import type { Work } from "./steps";

/** What a converter makes of a file. */
export interface Converted {
  result: ExtractResult;
  summary: string;
  tags: string[];
  genre: string;
  /** Pictures that are only in the original file. */
  left: number;
}

/** About this much HTML is cleaned in one go: a few milliseconds' work, even on a phone. */
const STRETCH = 40_000;

export interface Collected { html: string; text: string; words: number }

export interface Collector {
  /** Adds one block, such as "<p>…</p>". */
  add(block: string): Promise<void>;
  /** Everything together, without the ids nothing links to and the links that lead to nothing. */
  finish(): Promise<Collected>;
}

export function collector(work: Work): Collector {
  const html: string[] = [], text: string[] = [];
  let waiting: string[] = [], size = 0, words = 0, inText = false, pause = false;
  const flush = async () => {
    const clean = sanitizeArticle(waiting.join("\n"));
    waiting = []; size = 0;
    await work.step();
    if (!clean) return;
    const plain = textOfHtml(clean);
    html.push(clean);
    if (plain) text.push(plain);
    await work.step();
    words += countWords(plain);
    await work.step();
  };
  return {
    async add(block) {
      if (!block) return;
      // A line between two paragraphs is a pause. At the start, at the end or beside a heading it says nothing.
      if (block === "<hr>") { pause = inText; return; }
      inText = !/^<h\d/.test(block);
      if (pause && inText) waiting.push("<hr>");
      pause = false;
      waiting.push(block);
      size += block.length;
      if (size > STRETCH) await flush();
    },
    async finish() {
      if (waiting.length) await flush();
      const wanted = new Set<string>(), there = new Set<string>();
      for (const h of html) {
        for (const m of h.matchAll(/ href="#([^"]+)"/g)) wanted.add(m[1]);
        for (const m of h.matchAll(/ id="([^"]+)"/g)) there.add(m[1]);
      }
      for (const [i, h] of html.entries()) {
        html[i] = h.replace(/ id="([^"]*)"/g, (all, id: string) => (wanted.has(id) ? all : "")).replace(/<a><\/a>/g, "")
          .replace(/<a href="#([^"]*)">((?:(?!<\/?a\b)[\s\S])*)<\/a>/g, (all, id: string, words: string) => (there.has(id) ? all : words));
        await work.step();
      }
      return { html: html.join("\n"), text: text.join("\n\n"), words };
    },
  };
}
