// What the highlight colours mean, and what happens after highlighting. Marking a passage helps little by
// itself; being asked about it later does. So each meaning leads somewhere: a summary, a card, a task…
// People can rename a colour, change what it does, or leave it a plain colour. The label always stands next
// to the colour, so nobody has to tell the colours apart.
import { canonColor, HL_COLORS } from "./palette";
import type { Highlight, HighlightMeaning, MeaningId } from "./types";
import { obj, oneOf, str } from "./values";

export interface Meaning {
  id: MeaningId;
  label: string;
  /** For the toolbar, where six stand side by side. */
  short: string;
  /** The colour it starts with. */
  color: string;
  /** What happens to the passage, for the picker and Settings. */
  next: string;
}

export const MEANINGS: readonly Meaning[] = [
  { id: "important", label: "Important", short: "Important", color: "yellow", next: "Added to the chapter summary" },
  { id: "new", label: "New knowledge", short: "New", color: "blue", next: "Made into a flashcard" },
  { id: "confusing", label: "Confusing", short: "Confusing", color: "coral", next: "Kept to clear up, with an explanation when you ask" },
  { id: "action", label: "Actionable", short: "Action", color: "mint", next: "Added to your actions" },
  { id: "idea", label: "Interesting idea", short: "Idea", color: "purple", next: "Saved to your ideas" },
  { id: "word", label: "New vocabulary", short: "Word", color: "orange", next: "Added to vocabulary revision" },
];
export const MEANING_IDS = MEANINGS.map((m) => m.id);
export type Meanings = Record<string, HighlightMeaning>;
export const DEFAULT_MEANINGS: Meanings = Object.fromEntries(MEANINGS.map((m) => [m.color, { label: "", does: m.id }]));
export const LABEL_MAX = 24;

export const meaningInfo = (id: MeaningId): Meaning => MEANINGS.find((m) => m.id === id)!;
export const colorName = (color: string) => HL_COLORS.find((c) => c.id === canonColor(color))?.name ?? "Yellow";

/** What a colour does ("important", "new"…), or undefined for a plain colour. */
export function meaningOf(color: string, meanings: Meanings = DEFAULT_MEANINGS): MeaningId | undefined {
  const does = meanings[canonColor(color)]?.does;
  return does && does !== "none" ? does : undefined;
}

/** The name shown next to a colour: the person's own, else the usual one, else the colour's name. */
export function labelOf(color: string, meanings: Meanings = DEFAULT_MEANINGS): string {
  const m = meanings[canonColor(color)];
  return m?.label || (m && m.does !== "none" ? meaningInfo(m.does).label : "") || colorName(color);
}

/** The same for the toolbar: one word for the usual meanings, the person's own name as they wrote it. */
export function shortLabelOf(color: string, meanings: Meanings = DEFAULT_MEANINGS): string {
  const m = meanings[canonColor(color)];
  return m?.label || (m && m.does !== "none" ? meaningInfo(m.does).short : "") || colorName(color);
}

/** The first colour in the menu that does this, else any colour that does, or undefined. */
export function colorFor(id: MeaningId, meanings: Meanings = DEFAULT_MEANINGS, menu: string[] = []): string | undefined {
  return [...menu.map(canonColor), ...HL_COLORS.map((c) => c.id)].find((c) => meanings[c]?.does === id);
}

/** Saved meanings, cleaned: known colours only, short labels; null when there is nothing usable to read. */
export function validMeanings(v: unknown): Meanings | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Meanings = {};
  for (const [c, raw] of Object.entries(v)) {
    const color = canonColor(c), m = obj(raw);
    if (!HL_COLORS.some((x) => x.id === color) || out[color]) continue;
    const label = str(m.label).replace(/\s+/g, " ").trim().slice(0, LABEL_MAX);
    const does = oneOf(m.does, [...MEANING_IDS, "none"] as const, "none");
    if (does !== "none" || label) out[color] = { label, does };
  }
  return out;
}

/** The highlights that do this, e.g. every "Confusing" passage. */
export const withMeaning = (rows: Highlight[], id: MeaningId, meanings: Meanings = DEFAULT_MEANINGS) => rows.filter((h) => meaningOf(h.color, meanings) === id);
