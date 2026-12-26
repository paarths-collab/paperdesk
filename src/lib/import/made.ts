// What the readers of the other kinds of book (Kindle, FictionBook, rich text, OpenDocument, slides) have in common:
// they write plain HTML, and it goes through the same blocks, cleaning, picture rules and limits as an EPUB.
import { ReaderError } from "../types";
import { blockHtml, SAME_IDS, walk, type Block, type How } from "./blocks";
import { tagsFrom } from "./book";
import { loose, scenes } from "./chapters";
import { collector, type Converted } from "./collect";
import { languageOf } from "./language";
import { looksOf } from "./page";
import { coverOf, PICTURES, picturesIn, type Source } from "./pictures";
import type { Work } from "./steps";
import { titleFromName } from "./xml";

export interface Made {
  /** The text in pieces (a chapter, a slide), each parsed on its own so that the page is never held up for long.
   *  Pictures are <img data-pic="name" alt="…">; links inside the book are href="#id". */
  parts: string[];
  extractor: string;
  pictures?: Source;
  title?: string;
  author?: string;
  lang?: string;
  published?: string;
  subjects?: string[];
  summary?: string;
  /** The name of the cover among the pictures. */
  cover?: string;
  css?: string;
  notes?: string[];
  /** The file is a zip that holds the pictures, so those too big for the item can be shown from it while reading. */
  zipped?: boolean;
}

const NO_PICTURES: Source = { bytes: async () => new Uint8Array() };
/** The most HTML one file may turn into (the whole Bible is about 6 MB of it). */
export const HTML_MAX = 40 * 1024 * 1024;

export const tooLong = () => new ReaderError("too-big", "This file has more text than Paperdesk can hold. Split it, and add the parts.");
const empty = () => new ReaderError("no-article", "There are no words in this file that Paperdesk can read.");

export async function madeItem(m: Made, file: File, work: Work): Promise<Converted> {
  if (m.parts.reduce((n, p) => n + p.length, 0) > HTML_MAX) throw tooLong();
  const source = m.pictures ?? NO_PICTURES, pics = picturesIn(source), tags = new Map<Element, string>(), looks = looksOf(m.css ?? "");
  const how: How = {
    id: SAME_IDS.id, lang: m.lang ?? "", picture: (el) => tags.get(el) ?? "", ...looks,
    link: (href) => (href.startsWith("#") || /^(https?|mailto):/i.test(href) ? href : ""),
  };
  const blocks: Block[] = [];
  for (const [i, part] of m.parts.entries()) {
    if (m.parts.length > 3) work.say(`Part ${i + 1} of ${m.parts.length}`, i + 1, m.parts.length);
    const page = new DOMParser().parseFromString(`<body>${part}</body>`, "text/html");
    for (const img of page.querySelectorAll("img[data-pic]")) {
      tags.set(img, await pics.tag(img.getAttribute("data-pic")!, img.getAttribute("alt") ?? ""));
      await work.step();
    }
    for (const b of walk(page.body, how, [])) {
      blocks.push(b);
      if (blocks.length % 25 === 0) await work.step();
    }
  }
  const out = collector(work);
  for (const b of loose(scenes(blocks), 0, true).blocks) await out.add(blockHtml(b, SAME_IDS));
  const { html, text, words } = await out.finish();
  if (!words) throw empty();
  const filled = await pics.fill(html, text, work), notes = [...(m.notes ?? [])];
  if (filled.left && !m.zipped) {
    notes.push(filled.left === 1 ? "One picture was too big to come along." : `${filled.left} pictures were too big to come along.`);
    filled.html = filled.html.replace(PICTURES, (tag) => (/ src=/.test(tag) ? tag : "")).replace(/<figure>(?:<figcaption>[\s\S]*?<\/figcaption>)?<\/figure>\n?/g, "");
    filled.left = 0;
  }
  const title = m.title?.trim() || blocks.find((b) => b.kind === "h")?.text.slice(0, 200) || titleFromName(file.name);
  return {
    result: {
      title, author: m.author?.trim() ?? "", siteName: file.name, published: m.published ?? "", url: "", html: filled.html, text, words,
      leadImage: m.cover ? await coverOf(source, m.cover) : "", previewOnly: false, extractor: m.extractor,
      lang: languageOf(m.lang ?? "", text) || undefined, notes,
    },
    summary: m.summary ?? "", tags: tagsFrom(m.subjects ?? []), genre: "", left: filled.left,
  };
}
