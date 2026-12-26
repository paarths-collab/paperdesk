// What two people can talk about, and the conversation itself: which words are chosen, how they are sent, and a check
// of what comes back before it is read out to anyone.
import type { AiContext } from "../../lib/ai";
import { canSpoil } from "../../lib/aiContext";
import type { DataOf } from "../../lib/aiTasks";
import { askOnce, textKey } from "../../lib/once";
import { findQuote } from "../../lib/quotes";
import type { Place } from "../../lib/search";
import { keep, listKept } from "../../lib/study";
import { wordsOf } from "../../lib/words";
import { guessLang, langName } from "../listen/language";
import { readSoFar, sectionHere } from "../passage";
import type { Reader } from "../reader";

export type Line = DataOf<"podcast">["lines"][number];
export type What = "section" | "read" | "all";
export type Minutes = 3 | 6 | 10;

export interface Choice {
  what: What;
  name: string;
  /** The words, as they would be sent. */
  text: string;
  /** What the talk is said to be made from: "this section", "this chapter". */
  from: string;
  /** The heading, when it is one section. */
  section: string;
}

/** What can be talked about here. Of a story that isn't finished, nothing that hasn't been read. */
export function choicesFor(r: Reader): Choice[] {
  const { api, doc } = r;
  if (!api) return [];
  const story = canSpoil(doc), read = readSoFar(r), root = api.root, out: Choice[] = [];
  const sections = api.sections();
  if (sections.length > 1) {
    // In a story: the one the reader has got to, not one further on that happens to be on the screen.
    const s = sectionHere(r, story ? Math.max(0, read - 1) : undefined);
    const end = s && (story ? Math.min(s.end, read) : s.end);
    const text = s ? wordsOf(root, s.start, end!) : "";
    if (text.trim()) out.push({ what: "section", name: "This section", text, from: doc.kind === "book" ? "this chapter" : "this section", section: s!.title });
  }
  const soFar = wordsOf(root, 0, read);
  if (soFar.trim()) out.push({ what: "read", name: "What I’ve read so far", text: soFar, from: "what you have read", section: "" });
  const all = wordsOf(root);
  if (!story && all.trim()) out.push({ what: "all", name: doc.kind === "book" ? "The whole book" : "The whole article", text: all, from: doc.kind === "book" ? "this book" : "this article", section: "" });
  return out;
}

/** Fewer words than this are not worth a part of their own. */
const PART_MIN = 1500;

/** One request a part: about three minutes of talk each. Cut between paragraphs. */
export function partsOf(text: string, minutes: Minutes): string[] {
  const want = Math.max(1, Math.min(minutes === 3 ? 1 : minutes === 6 ? 2 : 3, Math.floor(text.length / PART_MIN)));
  const out: string[] = [];
  let from = 0;
  for (let left = want; left > 1; left--) {
    const to = from + Math.ceil((text.length - from) / left), line = text.indexOf("\n", to), space = text.indexOf(" ", to);
    const cut = line >= 0 && line - to < 800 ? line + 1 : space >= 0 ? space + 1 : text.length;
    out.push(text.slice(from, cut));
    from = cut;
  }
  out.push(text.slice(from));
  return out.filter((p) => p.trim());
}

function promptFor(i: number, n: number, minutes: Minutes): string {
  const lines = minutes === 3 ? "14 to 18" : "18 to 26";
  if (n === 1) return `Write ${lines} lines.`;
  const where = i === 0 ? "This is the start of a longer conversation: don’t wrap up or ask a closing question."
    : i === n - 1 ? "This is the end of a longer conversation: go straight on without a greeting, and close with one question for the listener."
      : "This is the middle of a longer conversation: go straight on without a greeting, and don’t wrap up.";
  return `Write ${lines} lines about part ${i + 1} of ${n}. ${where}`;
}

/** The lines as they can be read out: no speaker's name in the words, no stage directions, nothing empty. */
export function tidyLines(lines: readonly Line[]): Line[] {
  return lines.map((l) => ({
    ...l,
    text: l.text.replace(/^\s*(?:(?:host|speaker)\s*)?[AB]\s*[:：]\s*/i, "").replace(/\[[^\]]{0,60}\]|\((?:laughs?|chuckles?|music|pause|sighs?)[^)]{0,30}\)|\*[^*]{0,40}\*/gi, " ").replace(/\s+/g, " ").trim(),
  })).filter((l) => l.text);
}
/** Fewer than this is no conversation. */
const FEWEST = 4;

export interface Talk {
  title: string;
  what: What;
  minutes: Minutes;
  from: string;
  section: string;
  lines: Line[];
  /** Said under the label: it came out in another language, or short of what was asked. */
  note: string;
  by: string;
  key: string;
}

const keyOf = (c: Choice, minutes: Minutes) => `talk:${c.what}:${minutes}:${textKey(c.text)}`;

export function noteFor(lines: readonly Line[], material: string): string {
  const wanted = guessLang(material), got = guessLang(lines.map((l) => l.text).join(" "));
  return wanted && got && wanted.split("-")[0] !== got.split("-")[0] ? `It came out in ${langName(got)}, not ${langName(wanted)}.` : "";
}

/** Makes it, one request a part (a part made before isn't asked for again), and keeps it with the item. */
export async function makeTalk(docId: string, choice: Choice, minutes: Minutes, context: (text: string) => AiContext[], signal: AbortSignal, onPart: (i: number, n: number) => void): Promise<Talk> {
  const parts = partsOf(choice.text, minutes), lines: Line[] = [];
  let title = "", by = "", cut = false;
  for (const [i, part] of parts.entries()) {
    onPart(i + 1, parts.length);
    const made = await askOnce("podcast", { docId, key: `part:${minutes}:${i}/${parts.length}:${textKey(part)}` }, { prompt: promptFor(i, parts.length, minutes), context: context(part), signal });
    const clean = tidyLines(made.data.lines);
    if (clean.length < FEWEST) throw new Error("The AI didn’t write a conversation. Try again.");
    lines.push(...clean);
    title ||= made.data.title;
    by = made.by;
    cut ||= !!made.cut;
  }
  const note = [noteFor(lines, choice.text), cut ? "It stopped before the end." : ""].filter(Boolean).join(" ");
  const talk: Talk = { title: title || "A conversation", what: choice.what, minutes, from: choice.from, section: choice.section, lines, note, by, key: keyOf(choice, minutes) };
  // Half of one isn't kept, and one that can't be kept (no room) can still be listened to.
  if (!cut) await keep(docId, "podcast", talk.key, talk, by).catch(() => {});
  return talk;
}

/** The talks kept for this item, newest first. */
export async function keptTalks(docId: string): Promise<Talk[]> {
  const rows = await listKept(docId, "podcast").catch(() => []);
  return rows.sort((a, b) => b.updatedAt - a.updatedAt).map((row) => row.data as Talk)
    .filter((t) => !!t && typeof t.key === "string" && t.key.startsWith("talk:") && Array.isArray(t.lines) && t.lines.every((l) => l && typeof l.text === "string" && (l.who === "A" || l.who === "B")));
}

/** Where in the page the words a line is about are, or null. */
export function passageOf(r: Reader, line: Line): Place | null {
  return r.api && line.quote.trim().length > 7 ? findQuote(r.api.text(), line.quote, readSoFar(r)) : null;
}
