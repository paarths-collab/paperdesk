// Conversations about an item, kept with it (and synced like every kept result). Only finished answers are kept. The
// passages that went along are kept as places in the text, not as words, so a long chat stays small.
import { keep, listKept, removeKept, getKept, keptId } from "./study";
import type { AiEffort, AiEngine, AiModel } from "./types";
import type { AiErrorCode, AiSource, AiTask } from "./ai";
import type { AiPreferences } from "./aiCatalog";
import type { Share } from "./aiContext";

export interface Passage { text: string; section?: string; /** Where it starts in the text. */ start?: number }
/** A passage that went along: where it is in the page's text, and its first letters to find it again if the text changes. */
export type Part = [start: number, end: number, head: string];

export interface Turn {
  id: string;
  at: number;
  question: string;
  task: AiTask;
  /** The question is about the section being read, not the whole item. */
  scope?: "section";
  passage?: Passage | null;
  /** Asked with a button, in the app's own words. */
  byButton?: boolean;
  options: { model: AiModel; modelId?: AiPreferences["quick"]; effort: AiEffort };
  web: boolean;
  engine?: "openai";
  state: "asking" | "done" | "stopped" | "error";
  text: string;
  by?: { model: string; engine: AiEngine };
  sources?: AiSource[];
  incomplete?: boolean;
  /** The passages in the order of their marks. */
  parts?: Part[];
  /** The AI saw only parts of a long text. */
  partial?: boolean;
  /** Nothing from here on went along (a place in the text). Left out: nothing was held back. */
  upTo?: number;
  /** How much of the item the answer was made from (Settings → Privacy). Left out in older chats: perhaps all of it. */
  shared?: Share;
  error?: { code: AiErrorCode; message: string };
}
export interface Chat { id: string; at: number; turns: Turn[] }

export const MAX_CHATS = 10;
export const MAX_TURNS = 30;
/** Most letters of one answer, and of one whole chat. */
const ANSWER_MOST = 24_000, CHAT_MOST = 150_000;
/** The row that says whether only what was read may go along; every other row of the kind is a chat. */
const SPOILERS = "spoilers";

/** What of a turn is worth keeping: nothing that is still on its way or went wrong. */
export const keepable = (t: Turn): boolean => t.state === "done" || (t.state === "stopped" && !!t.text);

/** A question that isn't being answered any more counts as stopped. */
export const settled = (turns: Turn[]): Turn[] => turns.map((t) => (t.state === "asking" ? { ...t, state: "stopped" } : t));

const SHARES: Share[] = ["passage", "part", "all"];
/** Was an earlier answer made from no more than may be sent now? */
export const withinShare = (t: Turn, now: Share): boolean => SHARES.indexOf(t.shared ?? "all") <= SHARES.indexOf(now);

/** The newest turns that fit, long words cut short. */
export function trimmed(turns: Turn[]): Turn[] {
  const out: Turn[] = [];
  let size = 0;
  for (const t of turns.filter(keepable).slice(-MAX_TURNS).reverse()) {
    const small: Turn = { ...t, text: t.text.slice(0, ANSWER_MOST), ...(t.passage && { passage: { ...t.passage, text: t.passage.text.slice(0, 1500) } }) };
    size += JSON.stringify(small).length;
    if (size > CHAT_MOST && out.length) break;
    out.unshift(small);
  }
  return out;
}

const turnsOf = (data: unknown): Turn[] => {
  const turns = (data as { turns?: unknown } | null)?.turns;
  // A kept row never says "asking": nothing is on its way for it, and it would lock the tab.
  return Array.isArray(turns) ? settled(turns.filter((t): t is Turn => !!t && typeof t.id === "string" && typeof t.question === "string" && typeof t.text === "string")) : [];
};

/** The item's chats, the one last added to first. */
export async function listChats(docId: string): Promise<Chat[]> {
  const rows = await listKept(docId, "chat");
  return rows.filter((r) => r.key !== SPOILERS).map((r) => { const turns = turnsOf(r.data); return { id: r.key, at: turns.at(-1)?.at ?? r.created, turns }; })
    .filter((c) => c.turns.length).sort((a, b) => b.at - a.at);
}

/** Saves a chat. What another device added to it stays. The oldest chats beyond the limit are removed. */
export async function saveChat(docId: string, id: string, turns: Turn[]): Promise<void> {
  const mine = trimmed(turns);
  if (!mine.length) return;
  const ids = new Set(mine.map((t) => t.id)), stored = turnsOf((await getKept(docId, "chat", id))?.data);
  const all = trimmed([...stored.filter((t) => !ids.has(t.id)), ...mine].sort((a, b) => a.at - b.at));
  await keep(docId, "chat", id, { turns: all }, all.at(-1)?.by?.model ?? "");
  for (const old of (await listChats(docId)).filter((c) => c.id !== id).slice(MAX_CHATS - 1)) await removeChat(docId, old.id);
}
export const removeChat = (docId: string, id: string): Promise<void> => removeKept(keptId(docId, "chat", id));
/** Brings a removed chat back as it was. */
export const restoreChat = async (docId: string, chat: Chat): Promise<void> => {
  const turns = trimmed(settled(chat.turns));
  if (turns.length) await keep(docId, "chat", chat.id, { turns }, turns.at(-1)?.by?.model ?? "");
};

/** "Only what I’ve read so far", as last chosen for this item. */
export const onlyReadChosen = async (docId: string): Promise<boolean | undefined> => {
  const v = (await getKept<{ only?: unknown }>(docId, "chat", SPOILERS))?.data?.only;
  return typeof v === "boolean" ? v : undefined;
};
export const chooseOnlyRead = async (docId: string, only: boolean): Promise<void> => { await keep(docId, "chat", SPOILERS, { only }); };
