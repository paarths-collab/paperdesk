// What the three kinds of Kindle export have in common: places, colours, and notes that belong to a highlight.
import { count, pagePlace, same } from "./text";
import type { Mark } from "./types";

const LOCATION = /(?:location|loc\.|position|posición|posizione|posição|emplacement|locatie|[Мм]есто|位置(?:\s*No\.)?)\s*#?\s*(\d[\d.,]*)(?:\s*[-–]\s*(\d[\d.,]*))?/i;
const PAGE = /(?:\bpage|\bseite|página|\bpagina|[Сс]траниц[еа])\s+([ivxlcdm]+\b|\d[\d.,]*)(?:\s*-\s*(?:[ivxlcdm]+\b|\d[\d.,]*))?|(\d+)\s*ページ|ページ\s*(\d+)|第\s*(\d+)\s*页/i;

/** The page and location a heading names, with the words shown below the quote. */
export function kindlePlace(said: string): Pick<Mark, "place" | "order" | "range"> & { location: number } {
  const loc = LOCATION.exec(said), at = PAGE.exec(said);
  const page = at ? at[1] ?? at[2] ?? at[3] ?? at[4] : "";
  const from = count(loc?.[1]);
  let to = count(loc?.[2]);
  // Short ends: "143-46" means 143 to 146.
  if (to && to < from) to = from - (from % 10 ** String(to).length) + to;
  return {
    place: pagePlace(page, from || undefined),
    location: from,
    order: from || count(page) * 17,
    range: from ? [from, to || from] : undefined,
  };
}

const COLOURS: [RegExp, string][] = [
  [/yellow|gelb|jaune|amarill|amarel|giallo|黄/i, "yellow"],
  [/blue|blau|bleu|azul|\bblu\b|蓝|青/i, "blue"],
  [/pink|rosa|\brose|粉|ピンク/i, "pink"],
  [/orange|naranja|arancio|laranja|橙|オレンジ/i, "orange"],
];
export const kindleColour = (said: string): string => COLOURS.find(([r]) => r.test(said))?.[1] ?? "";

const overlaps = (a: Mark, b: Mark) => !!a.range && !!b.range && a.range[0] <= b.range[1] && b.range[0] <= a.range[1];

/**
 * Is `a` an earlier or shorter go at `b`? A Kindle keeps every try when a highlight is stretched. In a PDF there is
 * only the page to go by, so there the shorter words must start or end the longer ones.
 */
function repeats(a: Mark, b: Mark, aText: string, bText: string): boolean {
  if (a.range || b.range) { if (!overlaps(a, b)) return false; }
  else if (aText !== bText) {
    const [short, long] = aText.length < bText.length ? [aText, bText] : [bText, aText];
    return short.includes(" ") && (long.startsWith(`${short} `) || long.endsWith(` ${short}`));
  }
  if (!aText || !bText) return aText === bText;
  return bText.includes(aText) || aText.includes(bText);
}

/** Marks in the order a Kindle wrote them down, without its repeats, and each note with the highlight it was typed on. */
export function joinKindle(marks: Mark[]): Mark[] {
  const kept: Mark[] = [], words = new Map<Mark, string>(), byStart = new Map<number, Mark[]>(), loose: Mark[] = [];
  // Only marks starting near each other can repeat one another, so they are looked up in buckets of places.
  const bucket = (n: number) => Math.floor(n / 50);
  const byPage = new Map<string, Mark[]>();
  const near = (m: Mark): Mark[] => {
    if (!m.range) return byPage.get(m.place) ?? [];
    const out: Mark[] = [];
    for (let b = bucket(m.range[0]) - 2; b <= bucket(m.range[1]) + 1; b++) out.push(...(byStart.get(b) ?? []));
    return out;
  };
  const listed = (m: Mark): Mark[] | undefined => {
    if (!m.range && !m.place) return undefined;
    const map: Map<unknown, Mark[]> = m.range ? byStart : byPage, key = m.range ? bucket(m.range[0]) : m.place;
    let list = map.get(key);
    if (!list) map.set(key, (list = []));
    return list;
  };
  for (const m of marks) {
    if (m.kind === "note") { loose.push(m); continue; }
    const text = same(m.text);
    const old = near(m).find((k) => words.has(k) && k.kind === m.kind && repeats(k, m, words.get(k)!, text));
    if (old) {
      // The later entry is the one the person ended with.
      kept[kept.indexOf(old)] = { ...m, note: m.note || old.note, color: m.color || old.color };
      words.delete(old);
      const list = listed(old)!;
      list.splice(list.indexOf(old), 1);
    } else kept.push(m);
    const now = old ? kept.find((k) => k.range === m.range && k.text === m.text)! : m;
    words.set(now, text);
    listed(now)?.push(now);
  }
  return [...kept, ...placeNotes(lastOfTyping(loose), near)];
}

/** A note typed letter by letter is saved each time: only the finished one is kept. */
function lastOfTyping(notes: Mark[]): Mark[] {
  const byPlace = new Map<string, Mark[]>();
  notes.forEach((n, i) => {
    const key = n.range ? String(n.range[0]) : n.place || `#${i}`;
    const list = byPlace.get(key) ?? [];
    const before = list.findIndex((o) => n.note.startsWith(o.note) || o.note.startsWith(n.note));
    if (before >= 0) list.splice(before, 1);
    list.push(n);
    byPlace.set(key, list);
  });
  return [...byPlace.values()].flat();
}

/** Gives each note to the highlight it sits in (best: the one that ends there); the others stay on their own. */
function placeNotes(notes: Mark[], near: (m: Mark) => Mark[]): Mark[] {
  return notes.filter((n) => {
    if (!n.range) return true;
    const at = n.range[0];
    const around = near(n).filter((h) => h.kind === "highlight" && h.range && h.range[0] <= at && at <= h.range[1]);
    const host = around.find((h) => h.range![1] === at) ?? around[around.length - 1];
    if (!host) return true;
    host.note = host.note && host.note !== n.note ? `${host.note}\n${n.note}` : n.note;
    return false;
  });
}

/** In the app's page and the e-mailed table a note simply follows its highlight. */
export function joinNext(marks: Mark[]): Mark[] {
  const out: Mark[] = [];
  let host: Mark | null = null;
  for (const m of marks) {
    const at = m.range?.[0] ?? m.order, from = host ? host.range?.[0] ?? host.order : 0;
    // A note stands at the end of its highlight, so a little further on than where that starts.
    if (m.kind === "note" && host && at >= from && at - from <= 60) host.note = host.note ? `${host.note}\n${m.note}` : m.note;
    else {
      out.push(m);
      if (m.kind === "highlight") host = m;
    }
  }
  return out;
}
