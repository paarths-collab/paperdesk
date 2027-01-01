// One search for every catalogue that can be searched. Each answers in its own time; the same book from two of
// them is shown once.
import { said } from "../../lib/feeds/server";
import { loadCatalogue, searchAddress } from "../../lib/opds/client";
import type { Source } from "../../lib/opds/catalogues";
import type { Entry } from "../../lib/opds/parse";
import { fold } from "../../lib/search";

/** What went wrong, for a reader. (The server's word about a missing contact address is for whoever runs it.) */
export const toReader = (e: unknown): string => {
  const words = said(e);
  return (e as { code?: string })?.code === "no-contact" || /contact address/.test(words) ? "This library can’t be reached from here." : words;
};

export interface Hit { entry: Entry; source: Source; also: string[] }

/** "Austen, Jane, 1775-1817" and "Jane Austen" both give "austen". */
function surname(author: string): string {
  const name = fold(author).replace(/\b\d{3,4}\??(-\d{0,4}\??)?/g, "").trim();
  return (name.includes(",") ? name.split(",")[0] : name.split(/\s+/).at(-1) ?? "").replace(/[^\p{L}\p{M}]/gu, "");
}
const titleKey = (title: string) => fold(title).split(/[:;]/)[0].replace(/^(the|a|an) /, "").replace(/[^\p{L}\p{M}\p{N}]/gu, "");

export function join(hits: Hit[], entries: Entry[], source: Source): Hit[] {
  const out = [...hits];
  for (const entry of entries) {
    if (entry.type !== "book") continue;
    const key = titleKey(entry.title), who = surname(entry.authors[0] ?? "");
    const i = out.findIndex((h) => titleKey(h.entry.title) === key && !!who && surname(h.entry.authors[0] ?? "") === who);
    if (i < 0) out.push({ entry, source, also: [] });
    else if (out[i].source.id !== source.id && !out[i].also.includes(source.name)) out[i] = { ...out[i], also: [...out[i].also, source.name] };
  }
  return out;
}

export async function searchAt(source: Source, words: string, signal: AbortSignal): Promise<{ url: string; entries: Entry[] }> {
  let search = source.search ? { kind: "template" as const, href: source.search } : null;
  const found = search ?? (await loadCatalogue(source.url, signal)).search;
  if (!found) throw new Error("It can’t be searched.");
  const url = await searchAddress(found, words, source.url, source.extra, signal);
  return { url, entries: (await loadCatalogue(url, signal, source.url)).entries };
}
