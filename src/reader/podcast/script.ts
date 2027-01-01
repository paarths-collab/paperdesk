// What two people can talk about, and the conversation itself: which words are chosen, how they are sent, and a check
// of what comes back before it is read out to anyone.
import type { AiContext } from "../../lib/ai";
import { canSpoil, PART_MAX, WHOLE_MAX, type Share } from "../../lib/aiContext";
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

/** One request a part: about three minutes of talk each. Cut between paragraphs (at most `slack` characters on). */
export function partsOf(text: string, minutes: Minutes, slack = 800): string[] {
  const want = Math.max(1, Math.min(minutes === 3 ? 1 : minutes === 6 ? 2 : 3, Math.floor(text.length / PART_MIN)));
  const out: string[] = [];
  let from = 0;
  for (let left = want; left > 1; left--) {
    const to = from + Math.ceil((text.length - from) / left), line = text.indexOf("\n", to), space = text.indexOf(" ", to);
    const cut = line >= 0 && line - to < slack ? line + 1 : space >= 0 ? space + 1 : text.length;
    out.push(text.slice(from, cut));
    from = cut;
  }
  out.push(text.slice(from));
  return out.filter((p) => p.trim());
}

/** Room left in a request for the instructions that go with the words. */
const ASIDE = 500;
/** How many characters of the text one request can carry: what the person allows, and what the AI service takes. */
export const roomFor = (share: Share, limit?: number): number => Math.min(share === "part" ? PART_MAX : WHOLE_MAX, limit ? limit - ASIDE : Infinity);

/** The first `size` characters, to the end of a paragraph or a word. */
function start(text: string, size: number): string {
  if (text.length <= size) return text;
  const head = text.slice(0, size + 1), line = head.lastIndexOf("\n"), space = head.lastIndexOf(" ");
  return head.slice(0, line > size / 2 ? line + 1 : space > 0 ? space : size);
}
/** The last `size` characters, from the start of a paragraph or a word. */
function end(text: string, size: number): string {
  const from = text.length - size, line = text.indexOf("\n", from), space = text.indexOf(" ", from);
  return text.slice(line >= 0 && line - from < size / 2 ? line + 1 : space >= 0 ? space + 1 : from);
}

export interface Plan {
  /** What is sent, a request each. */
  parts: string[];
  /** What the talk can honestly be said to be made from. */
  from: string;
}

/** What will be sent, worked out before asking: all of it where it fits. Of what was read, else the last of it; of
 *  anything else, the start of each stretch. */
export function planFor(choice: Choice, minutes: Minutes, room: number): Plan {
  const whole = partsOf(choice.text, minutes);
  if (whole.every((p) => p.length <= room)) return { parts: whole, from: choice.from };
  if (choice.what === "read") {
    const slack = Math.min(800, Math.floor(room / 8));
    return { parts: partsOf(end(choice.text, whole.length * (room - slack - 20)), minutes, slack).map((p) => start(p, room)), from: "the last pages you read" };
  }
  return { parts: whole.map((p) => start(p, room)), from: `${whole.length > 1 ? "parts" : "the beginning"} of ${choice.from}` };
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
export async function makeTalk(docId: string, choice: Choice, minutes: Minutes, context: (text: string) => AiContext[], signal: AbortSignal, onPart: (i: number, n: number) => void, room = WHOLE_MAX): Promise<Talk> {
  const { parts, from } = planFor(choice, minutes, room), lines: Line[] = [];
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
  const talk: Talk = { title: title || "A conversation", what: choice.what, minutes, from, section: choice.section, lines, note, by, key: keyOf(choice, minutes) };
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
