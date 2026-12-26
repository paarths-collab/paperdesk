// The text cut into what someone reads at a time: paragraphs, sentences and phrases, as offsets into the item's
// text. Paragraphs are listed once; sentences and phrases are worked out for a paragraph when it is reached, so a
// long book costs nothing until it is read. Used by dynamic highlighting, one sentence at a time, speed reading…
import { readingBlocks, type KitApi } from "./kit";
import { unmarked } from "./noteMarks";
import { firstWhere } from "../lib/values";
import { phrases as cutPhrases, sentences as cutSentences } from "../lib/sentences";
import type { Place } from "../lib/search";

export interface Block {
  /** Its place in the list of blocks. */
  index: number;
  el: Element;
  start: number;
  end: number;
  heading: boolean;
}
export type UnitKind = "paragraph" | "sentence" | "phrase";

export interface Units {
  /** The language the text is written in ("en"). */
  lang: string;
  blocks: Block[];
  /** The block holding this offset, or the first one after it (the last one at the end). */
  blockAt(offset: number): Block | null;
  /** The units of a block, in order. */
  of(block: Block, kind: UnitKind, size?: number): Place[];
  /** The unit holding this offset, or the first one after it. */
  at(offset: number, kind: UnitKind, size?: number): Place | null;
  /** The next (1) or previous (-1) unit from this offset, or null at either end. */
  step(offset: number, by: 1 | -1, kind: UnitKind, size?: number): Place | null;
  text(p: Place): string;
}

const made = new WeakMap<KitApi, { text: string; units: Units }>();

/** The units of the item on screen (listed again only when its text changed). */
export function unitsOf(api: KitApi): Units {
  const text = api.text(), old = made.get(api);
  if (old && old.text === text) return old.units;
  const lang = api.root.closest<HTMLElement>("[lang]")?.lang || "en";
  const blocks = readingBlocks(api.root).map((el, index): Block => {
    const start = api.offsetOf(el, 0);
    return { index, el, start, end: start + (el.textContent || "").length, heading: /^H\d$/.test(el.tagName) };
  });
  const cut = new Map<string, Place[]>();
  const units: Units = {
    lang, blocks,
    blockAt: (offset) => blocks[Math.min(blocks.length - 1, firstWhere(0, blocks.length, (i) => blocks[i].end > offset))] ?? null,
    of(b, kind, size = 4) {
      const key = `${b.index} ${kind} ${kind === "phrase" ? size : ""}`;
      let list = cut.get(key);
      if (!list) {
        const words = text.slice(b.start, b.end), move = (from: number) => (p: Place): Place => [p[0] + from, p[1] + from];
        const whole = cutSentences(unmarked(api, b.el, b.start, b.end), lang, words);
        list = kind === "sentence" ? whole.map(move(b.start))
          : kind === "phrase" ? whole.flatMap((s) => cutPhrases(words.slice(s[0], s[1]), size, lang).map(move(b.start + s[0])))
          : whole.length ? [[b.start + whole[0][0], b.start + whole[whole.length - 1][1]]] : [];
        cut.set(key, list);
      }
      return list;
    },
    at(offset, kind, size) {
      for (let b = units.blockAt(offset); b; b = blocks[b.index + 1] ?? null) {
        const p = units.of(b, kind, size).find((x) => x[1] > offset);
        if (p) return p;
      }
      const last = blocks[blocks.length - 1], list = last ? units.of(last, kind, size) : [];
      return list[list.length - 1] ?? null;
    },
    step(offset, by, kind, size) {
      const here = units.at(offset, kind, size);
      if (!here) return null;
      // Between two units, the next one is the one after the gap.
      if (by > 0 && here[0] > offset) return here;
      const b = units.blockAt(here[0])!, list = units.of(b, kind, size), i = list.findIndex((p) => p[0] === here[0]) + by;
      if (list[i]) return list[i];
      for (let k = b.index + by; blocks[k]; k += by) {
        const next = units.of(blocks[k], kind, size);
        if (next.length) return by > 0 ? next[0] : next[next.length - 1];
      }
      return null;
    },
    text: (p) => text.slice(p[0], p[1]).replace(/\s+/g, " "),
  };
  made.set(api, { text, units });
  return units;
}
