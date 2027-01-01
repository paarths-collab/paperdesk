// What a drawing says, before anything has a place: the boxes in a sensible order, what hangs under what, and in
// words what can't be drawn as one clear arrow. The layout (diagram.ts) and the version to read as a list both start
// from this, so they always tell the same. An AI's drawing can have gaps in it: arrows to boxes that aren't there,
// the same box twice, no arrows at all. Nothing of that may break the picture or leave out a box.
import type { DataOf } from "../../lib/aiTasks";

export type Drawing = DataOf<"visual">;
export type DrawingKind = Drawing["kind"];
type Item = Drawing["nodes"][number];
type Link = Drawing["links"][number];

export interface Row {
  item: Item;
  /** How far in it hangs under an earlier row (0 = not at all). */
  depth: number;
  /** The row an arrow or line comes from (-1 = none): the step before, or what it hangs under. */
  from: number;
  /** The words on that arrow. */
  via: string;
  /** Its other arrows, in words. */
  also: string[];
  /** The idea in the middle, or one of the things being compared. */
  main: boolean;
  /** In a comparison: which of the things it is or belongs to (0 for the first). */
  sides: number[];
}
export interface Arranged { kind: DrawingKind; rows: Row[] }

const plain = (s: string) => s.replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const nameOf = (item: Item) => `“${item.label || item.note}”`;

/** Only what can be drawn: every box once and with words in it, arrows between boxes that are there. Null when no box is left. */
export function tidy(d: Drawing): Drawing | null {
  const nodes: Item[] = [], links: Link[] = [];
  d.nodes.forEach((n, i) => {
    const label = plain(n.label), note = plain(n.note);
    if (!label && !note) return;
    let id = n.id.trim() || `box ${i}`;
    if (nodes.some((x) => x.id === id)) id = `${id} ${i}`;
    // A box with only a sentence in it keeps it as a note: it is read, not a name that stands out.
    nodes.push({ id, label, note: note === label ? "" : note });
  });
  // Some answers name a box by its words instead of its id.
  const find = (ref: string) => { const r = ref.trim(); return r ? (nodes.find((n) => n.id === r) ?? nodes.find((n) => n.label.toLowerCase() === r.toLowerCase()))?.id : undefined; };
  for (const l of d.links) {
    const from = find(l.from), to = find(l.to);
    if (from && to && from !== to && !links.some((x) => x.from === from && x.to === to)) links.push({ from, to, label: plain(l.label) });
  }
  return nodes.length ? { ...d, title: plain(d.title), says: plain(d.says), nodes, links } : null;
}

/** The boxes in the order of their arrows; where those say nothing or go round, as they were given. */
function inOrder(nodes: Item[], links: Link[]): Item[] {
  const left = [...nodes], out: Item[] = [];
  while (left.length) {
    const free = left.findIndex((n) => !links.some((l) => l.to === n.id && left.some((x) => x.id === l.from)));
    out.push(...left.splice(Math.max(0, free), 1));
  }
  return out;
}

const row = (item: Item, more: Partial<Row> = {}): Row => ({ item, depth: 0, from: -1, via: "", also: [], main: false, sides: [], ...more });

/** Adds the arrows that weren't drawn to the boxes they start from, in words. */
function tellRest(rows: Row[], links: Link[], drawn: Set<Link>, say: (from: number, to: number) => string): void {
  for (const l of links) {
    if (drawn.has(l)) continue;
    const a = rows.findIndex((r) => r.item.id === l.from), b = rows.findIndex((r) => r.item.id === l.to), to = nameOf(rows[b].item);
    rows[a].also.push(l.label ? `${capital(l.label)}: ${to}` : `${say(a, b)} ${to}`);
  }
}

/** One after the other: steps, events, or a round that comes back to its beginning. */
function chain(d: Drawing): Row[] {
  const { nodes, links, kind } = d, order = kind === "timeline" ? nodes : inOrder(nodes, links), drawn = new Set<Link>();
  const rows = order.map((item, i): Row => {
    const back = kind === "cycle" && !i && order.length > 1, before = back ? order.length - 1 : i - 1;
    if (before < 0) return row(item);
    const link = links.find((l) => l.from === order[before].id && l.to === item.id);
    if (link) drawn.add(link);
    // Without an arrow between two steps that have none elsewhere either, the order itself is the arrow.
    const follows = kind !== "steps" || !links.some((l) => l.from === order[before].id || l.to === item.id);
    return row(item, { from: link || follows ? before : -1, via: link?.label ?? "" });
  });
  tellRest(rows, links, drawn, (a, b) => (b < a ? "Back to" : "Also leads to"));
  return rows;
}

/** At most this deep, so the boxes stay wide enough to read. */
const DEEPEST = 2;
/** One idea with the others around it: what hangs on it, then what hangs on those. */
function tree({ nodes, links }: Drawing, hub = nodes[0].id): Row[] {
  const drawn = new Set<Link>();
  const depth = new Map([[hub, 0]]), under = new Map<string, { id: string; link?: Link }[]>(), parent = new Map<string, string>(), queue = [hub];
  const hang = (id: string, on: string, link?: Link) => {
    under.set(on, [...(under.get(on) ?? []), { id, link }]);
    parent.set(id, on); depth.set(id, depth.get(on)! + 1); queue.push(id);
    if (link) drawn.add(link);
  };
  for (;;) {
    for (let at; (at = queue.shift()); ) for (const l of links) {
      const other = l.from === at ? l.to : l.to === at ? l.from : "";
      if (!other || depth.has(other)) continue;
      if (depth.get(at)! < DEEPEST) hang(other, at, l); else hang(other, parent.get(at)!);
    }
    // A box nobody points at still belongs in the picture.
    const lost = nodes.find((n) => !depth.has(n.id));
    if (!lost) break;
    hang(lost.id, hub);
  }
  const rows: Row[] = [], item = (id: string) => nodes.find((n) => n.id === id)!;
  const list = (id: string, from: number, link?: Link) => {
    const outward = !!link && link.to === id;
    const at = rows.push(row(item(id), { depth: depth.get(id)!, from, via: outward ? link.label : "", main: from < 0 })) - 1;
    // An arrow towards the middle is told in words, or it would read the wrong way round.
    if (link && !outward && link.label) rows[at].also.push(`${capital(link.label)}: ${nameOf(rows[from].item)}`);
    for (const k of under.get(id) ?? []) list(k.id, at, k.link);
  };
  list(hub, -1);
  tellRest(rows, links, drawn, () => "Goes with");
  return rows;
}

/** The things being compared: the boxes the arrows start from. Null when there aren't two to four of them. */
function things({ nodes, links: given }: Drawing): { heads: string[]; links: Link[] } | null {
  const fits = (heads: string[], links: Link[]) => (heads.length >= 2 && heads.length <= 4 ? { heads, links } : null);
  if (!given.length) return fits(nodes.map((n) => n.id), given);
  // Some answers point from each trait to its thing.
  const flip = new Set(given.map((l) => l.from)).size > new Set(given.map((l) => l.to)).size;
  const links = flip ? given.map((l) => ({ ...l, from: l.to, to: l.from })) : given;
  const starts = nodes.map((n) => n.id).filter((id) => links.some((l) => l.from === id)), first = starts.filter((id) => !links.some((l) => l.to === id));
  // “A, unlike B”: an arrow between the two things themselves, when the first one has traits of its own too.
  const next = links.filter((l) => l.from === first[0]).map((l) => l.to), both = first.length === 1 && next.some((id) => !starts.includes(id));
  return fits(both ? [...first, ...starts.filter((id) => next.includes(id))] : first, links);
}
/** The box with the most arrows. */
const busiest = ({ nodes, links }: Drawing): string => {
  const count = (id: string) => links.filter((l) => l.from === id || l.to === id).length;
  return nodes.reduce((a, b) => (count(b.id) > count(a.id) ? b : a)).id;
};

/** Things side by side, each with its traits, and then what they share. */
function sideBySide(d: Drawing): Row[] | null {
  const found = things(d);
  if (!found) return null;
  const { heads, links } = found, item = (id: string) => d.nodes.find((n) => n.id === id)!, drawn = new Set<Link>();
  const between = (from: string, to: string) => links.find((l) => l.from === from && l.to === to);
  /** Which things a trait belongs to. A trait of a trait goes where that one is. */
  const owners = (id: string, seen: string[] = []): number[] => {
    const mine = heads.flatMap((h, i) => (between(h, id) ? [i] : []));
    const up = mine.length ? undefined : links.find((l) => l.to === id && !seen.includes(l.from));
    return up ? owners(up.from, [...seen, id]) : mine;
  };
  const rest = d.nodes.filter((n) => !heads.includes(n.id)).map((n) => ({ n, sides: owners(n.id) })), rows: Row[] = [];
  heads.forEach((h, i) => {
    const at = rows.push(row(item(h), { main: true, sides: [i] })) - 1;
    for (const { n, sides } of rest.filter((x) => x.sides.length === 1 && x.sides[0] === i)) {
      const link = between(h, n.id);
      if (link) drawn.add(link);
      rows.push(row(n, { depth: 1, from: at, sides, via: link?.label ?? "" }));
    }
  });
  for (const { n, sides } of rest.filter((x) => x.sides.length !== 1)) {
    sides.forEach((i) => { const link = between(heads[i], n.id); if (link) drawn.add(link); });
    const whose = sides.length < heads.length ? sides.map((i) => item(heads[i]).label || item(heads[i]).note).join(" and ") : heads.length === 2 ? "Both" : "All of them";
    rows.push(row(n, { sides, via: whose }));
  }
  tellRest(rows, links, drawn, () => "Goes with");
  return rows;
}

/** The boxes in order, with what hangs under what. Null when there is nothing to draw. */
export function arrange(drawing: Drawing): Arranged | null {
  const d = tidy(drawing);
  if (!d) return null;
  // “Side by side” with nothing to put side by side is one idea with others around it.
  if (d.kind === "compare") { const rows = sideBySide(d); return rows ? { kind: "compare", rows } : { kind: "map", rows: tree(d, busiest(d)) }; }
  return { kind: d.kind, rows: d.kind === "map" ? tree(d) : chain(d) };
}

export interface Told { via: string; label: string; note: string; more: string[]; under: Told[] }
/** The same in words, for reading it as a list and for people who listen to the page. */
export function tell({ kind, rows }: Arranged): Told[] {
  const all = rows.map((r): Told => ({ via: r.via, label: r.item.label, note: r.item.note, more: [...r.also], under: [] })), top: Told[] = [];
  if (kind === "cycle" && rows.length > 1) {
    all[0].via = "";
    all[all.length - 1].more.push(againWords(rows));
  }
  rows.forEach((r, i) => (r.depth ? all[r.from].under : top).push(all[i]));
  return top;
}
/** What the last arrow of a round says. */
export const againWords = (rows: Row[]): string => `Then it starts again${rows[0].via && !/\bagain\b/i.test(rows[0].via) ? ` (${rows[0].via})` : ""}`;
