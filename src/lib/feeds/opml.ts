// A whole list of followed sources, in the file form feed readers share (OPML).
import { esc } from "../extract/text";
import { parseXml, resolve } from "./xml";

export interface Outline { url: string; title: string; tag: string }

/** The feeds in an OPML file, each with the folder it was in. null when it isn't OPML. */
export function parseOpml(text: string): Outline[] | null {
  const root = parseXml(text)?.documentElement;
  if (root?.localName !== "opml") return null;
  const out = new Map<string, Outline>();
  const walk = (el: Element, tag: string) => {
    for (const o of Array.from(el.children)) {
      const name = o.getAttribute("text") || o.getAttribute("title") || "";
      const url = resolve(o.getAttribute("xmlUrl"), "");
      if (url) out.set(url, { url, title: name, tag });
      else walk(o, o.localName === "outline" ? name : tag);
    }
  };
  walk(root, "");
  return [...out.values()];
}

export function writeOpml(feeds: { url: string; title: string; siteUrl?: string; tag?: string }[]): string {
  const line = (f: (typeof feeds)[number]) => `<outline type="rss" text="${esc(f.title)}" title="${esc(f.title)}" xmlUrl="${esc(f.url)}"${f.siteUrl ? ` htmlUrl="${esc(f.siteUrl)}"` : ""}/>`;
  const tags = [...new Set(feeds.map((f) => f.tag ?? ""))].sort();
  const body = tags.map((tag) => {
    const lines = feeds.filter((f) => (f.tag ?? "") === tag).map(line).join("\n");
    return tag ? `<outline text="${esc(tag)}" title="${esc(tag)}">\n${lines}\n</outline>` : lines;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n<head><title>Followed in Paperdesk</title></head>\n<body>\n${body}\n</body>\n</opml>\n`;
}
