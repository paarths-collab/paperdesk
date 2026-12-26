// What the notes' AI actions ask for, kept apart from the editor so it can be tested on its own.
// Everything the AI reads (selection, note, article, highlights) goes in `context` as quoted material;
// the prompt itself only says what to do with it. Results are previews: nothing goes into a note until
// the person accepts it.
import { passageWords } from "../lib/highlightWords";
import { docToText, titleFromText } from "../lib/notesMarkdown";
import { articleContext, savedReading, type Share } from "../lib/aiContext";
import type { Highlight } from "../lib/types";

export interface AiContextPart { label: string; title?: string; text: string }

export type NoteAiId =
  | "clearer" | "shorter" | "longer" | "friendlier" | "grammar" | "explain" | "simplify" | "summarise-sel" | "translate" | "bullets" | "checklist"
  | "continue" | "summarise-article" | "key-points" | "outline" | "questions" | "flashcards" | "actions" | "table" | "title-tags" | "draft";

export interface NoteAiAction {
  id: NoteAiId;
  label: string;
  /** "selection": works on the selected text (Replace is offered); "note": works on the whole note. */
  on: "selection" | "note";
  /** What it needs beyond the note. */
  needs?: "article" | "highlights";
  /** Words that find it in the "/" menu. */
  keywords?: string;
}

export const SELECTION_ACTIONS: NoteAiAction[] = [
  { id: "clearer", label: "Clearer", on: "selection" },
  { id: "shorter", label: "Shorter", on: "selection" },
  { id: "longer", label: "Longer", on: "selection" },
  { id: "friendlier", label: "Friendlier", on: "selection" },
  { id: "grammar", label: "Fix grammar", on: "selection" },
  { id: "explain", label: "Explain", on: "selection" },
  { id: "simplify", label: "Simplify", on: "selection" },
  { id: "summarise-sel", label: "Summarise", on: "selection" },
  { id: "translate", label: "Translate", on: "selection" },
  { id: "bullets", label: "Make bullets", on: "selection" },
  { id: "checklist", label: "Make a checklist", on: "selection" },
];

export const NOTE_COMMANDS: NoteAiAction[] = [
  { id: "continue", label: "Continue writing", on: "note", keywords: "more next write" },
  { id: "summarise-article", label: "Summarise this article into notes", on: "note", needs: "article", keywords: "summary article" },
  { id: "key-points", label: "Key points", on: "note", keywords: "main ideas summary" },
  { id: "outline", label: "Outline from my highlights", on: "note", needs: "highlights", keywords: "structure highlights" },
  { id: "questions", label: "Questions to think about", on: "note", keywords: "reflect discuss" },
  { id: "flashcards", label: "Flashcards", on: "note", keywords: "quiz study question answer" },
  { id: "actions", label: "Action items", on: "note", keywords: "todo tasks to do" },
  { id: "table", label: "Make a table", on: "note", keywords: "compare grid" },
  { id: "title-tags", label: "Suggest title and tags", on: "note", keywords: "name label" },
];

export const DRAFT_ACTION: NoteAiAction = { id: "draft", label: "First draft from these highlights", on: "note", needs: "highlights" };

export const LANGUAGES = ["English", "Spanish", "French", "German", "Italian", "Portuguese", "Hindi", "Gujarati", "Chinese", "Japanese", "Korean", "Arabic"];

export function actionById(id: NoteAiId): NoteAiAction | undefined {
  return [...SELECTION_ACTIONS, ...NOTE_COMMANDS, DRAFT_ACTION].find((a) => a.id === id);
}

const MD = "Reply with Markdown only (headings, lists, check lists, tables, bold and italic are fine), with no introduction and no closing remarks.";
const KEEP = "Keep the meaning and the language of the text, and keep any Markdown formatting it has.";

const PROMPTS: Record<NoteAiId, string> = {
  clearer: `Rewrite the selected text so it is clearer and easier to follow. ${KEEP} ${MD}`,
  shorter: `Rewrite the selected text so it is noticeably shorter, keeping every important point. ${KEEP} ${MD}`,
  longer: `Expand the selected text with more detail and explanation, without inventing facts that the note or article don't support. ${KEEP} ${MD}`,
  friendlier: `Rewrite the selected text in a warmer, friendlier tone. ${KEEP} ${MD}`,
  grammar: `Fix the spelling, grammar and punctuation of the selected text. Change nothing else. ${KEEP} ${MD}`,
  explain: `Explain the selected text in plain words, as a short note to add underneath it. ${MD}`,
  simplify: `Rewrite the selected text in simpler words and shorter sentences, for a general reader. ${KEEP} ${MD}`,
  "summarise-sel": `Summarise the selected text in a few sentences or bullet points. ${MD}`,
  translate: `Translate the selected text into {lang}. Keep its Markdown formatting. ${MD}`,
  bullets: `Turn the selected text into a bulleted list of its points. ${MD}`,
  checklist: `Turn the selected text into a check list of tasks ("- [ ] …"). ${MD}`,
  continue: `Continue writing the note from where it ends, in the same voice and format: one or two short paragraphs or list items. Reply with only the new text. ${MD}`,
  "summarise-article": `Summarise the article as notes: a short overview, then the main points as a bulleted list, then anything worth remembering. Use only what the article says. ${MD}`,
  "key-points": `List the key points of the note as a short bulleted list. Use only what the note says. ${MD}`,
  outline: `Make an outline (headings and nested bullets) that organises these highlights into the main ideas and how they connect. Use only the highlights. ${MD}`,
  questions: `Write 3 to 6 open questions to think about after reading this note, as a numbered list. ${MD}`,
  flashcards: `Make 4 to 8 study flashcards from the note, as a list where each item is "**Q:** question" followed by "**A:** answer" on the next line. Use only what the note says. ${MD}`,
  actions: `Pull out the action items (things to do) from the note as a check list ("- [ ] …"). If there are none, say so in one line. ${MD}`,
  table: `Turn the main information in the note into one Markdown table with a header row. ${MD}`,
  "title-tags": `Suggest a short title (at most 8 words) and 1 to 5 short lower-case tags for the note. Reply in exactly two lines:\nTitle: <the title>\nTags: <tag>, <tag>`,
  draft: `Write a first draft of a note built from these highlights: a one-line heading, a short summary, then the main ideas as bullet points, quoting sparingly. Use only the highlights and their notes. ${MD}`,
};

// ── What the person lets the AI see (Settings → Privacy, and "Keep away from AI" on an item) ──
/** The notepad of an item that is kept away belongs to it. */
export const AWAY_NOTE = "You keep this item away from AI, and its notepad with it. You can change that on the item’s page, under Edit.";
export const ONLY_SELECTION = "Your settings send only words you select, so the article stays here. You can change that in Settings → AI and privacy.";

/** The article a note belongs to, as much of it as may be sent; null when none of it may. */
export function articleFor(share: Share, d: Parameters<typeof savedReading>[0] | null | undefined): AiContextPart | null {
  return d?.text.trim() ? articleContext(share, savedReading(d))[0] ?? null : null;
}
/** A note without its quotes from items that are kept away. */
export function withoutQuotesFrom<T>(doc: T, away: Pick<ReadonlySet<string>, "has">): T {
  type Node = { type?: string; attrs?: { docId?: string }; content?: Node[] };
  const clean = (n: Node): Node => (Array.isArray(n?.content) ? { ...n, content: n.content.filter((c) => !(c.type === "quoteCard" && away.has(c.attrs?.docId ?? ""))).map(clean) } : n);
  return clean(doc as Node) as T;
}

/** A note as it may be sent: without those quotes, and without a title taken from one of them. */
export function sendableNote<T>(doc: T, title: string, away: Parameters<typeof withoutQuotesFrom>[1]): { doc: T; title: string } {
  const clean = withoutQuotesFrom(doc, away), left = docToText(clean);
  return { doc: clean, title: left === docToText(doc) ? title : titleFromText(left) || "Untitled" };
}

/** Trim long material to a safe size, saying so. */
export function clip(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? t.slice(0, max).trimEnd() + "\n\n[…the rest was left out to keep this short]" : t;
}

export function highlightsText(hs: { text: string; note?: string; title?: string }[]): string {
  return hs.map((h, i) => `${i + 1}. “${passageWords(h).replace(/\s+/g, " ").trim()}”${h.note?.trim() ? `\n   My note: ${h.note.trim()}` : ""}${h.title ? `\n   From: ${h.title}` : ""}`).join("\n");
}

export interface BuildInput {
  selection?: string;
  note: { title: string; markdown: string };
  article?: AiContextPart | null;
  /** Why there is no article, when the person's own choice is the reason. */
  noArticle?: string;
  highlights?: { text: string; note?: string; title?: string }[];
  language?: string;
}

/** The prompt and the quoted material for an action. Throws an Error with a plain-English message when something it needs is missing. */
export function buildRequest(action: NoteAiAction, input: BuildInput): { prompt: string; context: AiContextPart[] } {
  const context: AiContextPart[] = [];
  const noteText = clip(input.note.markdown, 24_000);
  if (action.on === "selection") {
    const sel = (input.selection || "").trim();
    if (!sel) throw new Error("Select some text in the note first.");
    context.push({ label: "Selected text", text: clip(sel, 12_000) });
    if (noteText && noteText !== sel) context.push({ label: "The rest of the note (for context only; don't rewrite it)", title: input.note.title, text: clip(noteText, 8_000) });
  } else if (action.needs === "article") {
    if (!input.article?.text.trim()) throw new Error(input.noArticle || "This works in an article's notepad, once the article has text.");
    context.push({ ...input.article, text: clip(input.article.text, 60_000) });
  } else if (action.needs === "highlights") {
    if (!input.highlights?.length) throw new Error(action.id === "draft" ? "There are no highlights in this note to draft from." : "There are no highlights to outline yet. Highlight some passages first.");
    context.push({ label: "Highlights", text: clip(highlightsText(input.highlights), 30_000) });
    if (noteText && action.id !== "draft") context.push({ label: "The note so far", title: input.note.title, text: noteText });
  } else {
    if (!noteText) throw new Error("Write something in the note first.");
    context.push({ label: "Note", title: input.note.title, text: noteText });
    if (input.article?.text.trim() && action.id !== "title-tags") context.push({ label: "The article this note is about (background)", title: input.article.title, text: clip(input.article.text, 20_000) });
  }
  const prompt = PROMPTS[action.id].replace("{lang}", input.language || "English");
  return { prompt, context };
}

/** "Title: …" / "Tags: a, b" → the title and tags (both may be empty). */
export function parseTitleTags(text: string): { title: string; tags: string[] } {
  const title = (/^\s*\**title\**\s*:\s*(.+)$/im.exec(text)?.[1] || "").replace(/^["“*#\s]+|["”*\s]+$/g, "").trim().slice(0, 120);
  const raw = /^\s*\**tags\**\s*:\s*(.+)$/im.exec(text)?.[1] || "";
  const tags = [...new Set(raw.split(/[,;]/).map((t) => t.replace(/^[#\s"“]+|["”\s.]+$/g, "").toLowerCase().trim()).filter((t) => t && t.length <= 40))].slice(0, 5);
  return { title, tags };
}

/** Highlights for "Outline" / "First draft": the article's, or the quote cards in the note. */
export function cardsAsHighlights(doc: unknown): { text: string; note: string; title: string }[] {
  const out: { text: string; note: string; title: string }[] = [];
  const walk = (n: any) => {
    if (!n || typeof n !== "object") return;
    if (n.type === "quoteCard") { const a = n.attrs || {}; if (a.text) out.push({ text: String(a.text), note: String(a.note || ""), title: String(a.title || "") }); return; }
    (Array.isArray(n.content) ? n.content : []).forEach(walk);
  };
  walk(doc);
  return out;
}

export const fromHighlights = (hs: Highlight[], title?: string) => hs.map((h) => ({ text: passageWords(h), note: h.note, title }));

// ── Errors in plain English ──
export interface AiProblem { message: string; useOpenAi: boolean; retry: boolean }

const ERR: Record<string, string> = {
  off: "AI is switched off. You can turn it on in Settings.",
  "not-set-up": "AI isn’t set up yet: Paperdesk’s server has no OpenAI key.",
  limit: "You’ve reached today’s AI limit. It resets tomorrow.",
  unauthorized: "Sign in to Paperdesk again to use AI.",
  network: "Couldn’t reach the AI. Check your connection and try again.",
  "too-long": "This is too long for the AI. Select a shorter part and try again.",
  server: "The AI had a problem. Try again in a moment.",
};

export function aiProblem(err: unknown): AiProblem {
  const code = (err && typeof err === "object" && "code" in err ? String((err as { code: unknown }).code) : "") || "server";
  const msg = err instanceof Error ? err.message.trim() : "";
  // The server's own message is plain English; fall back to ours when there isn't one.
  const message = msg && !/^(AiError|Error|TypeError|Failed to fetch)/i.test(msg) && msg.length < 300 ? msg : ERR[code] || ERR.server;
  return { message, useOpenAi: false, retry: code === "network" || code === "server" };
}

export const isAbort = (e: unknown) => !!e && typeof e === "object" && (e as { name?: string }).name === "AbortError";
