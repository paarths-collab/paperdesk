// The conversation that is open in the Ask tab of each item. It lasts as long as the item is open (a view built again,
// after a turned phone or a narrowed window, finds it, and an answer on its way goes on arriving), and what was
// answered is kept with the item (lib/chats.ts), so it is there the next time.
import { listChats, onlyReadChosen, saveChat, settled, type Chat, type Turn } from "../../lib/chats";

export interface Talk {
  docId: string;
  /** The id the chat is kept under. */
  chat: string;
  turns: Turn[];
  /** "Only what I’ve read so far", as chosen for this item; undefined: nothing was chosen. */
  onlyRead?: boolean;
  /** Settled once the kept chat and choice have been looked up. */
  ready: Promise<void>;
  running: AbortController | null;
  watch: Set<() => void>;
  /** Counts every change, for those who follow. */
  n: number;
}
const talks = new Map<string, Talk>();
const told = (talk: Talk) => { talk.n++; talk.watch.forEach((f) => f()); };

export function talkOf(docId: string): Talk {
  let talk = talks.get(docId);
  if (talk) return talk;
  const made: Talk = { docId, chat: crypto.randomUUID(), turns: [], running: null, watch: new Set(), n: 0, ready: Promise.resolve() };
  talks.set(docId, (talk = made));
  const fresh = made.chat;
  // Without a database to look in there is simply nothing kept.
  made.ready = Promise.all([listChats(docId).catch((): Chat[] => []), onlyReadChosen(docId).catch(() => undefined)]).then(([chats, only]) => {
    made.onlyRead ??= only;
    if (chats[0] && made.chat === fresh && !made.turns.length) { made.chat = chats[0].id; made.turns = chats[0].turns; }
    told(made);
  });
  return made;
}
export function change(talk: Talk, next: (turns: Turn[]) => Turn[]) {
  talk.turns = next(talk.turns);
  told(talk);
}
export function setOnlyRead(talk: Talk, only: boolean) {
  talk.onlyRead = only;
  told(talk);
}
/**
 * Puts another chat in front (none: a new, empty one). What was on its way stops, and is kept with the chat it belongs
 * to unless that chat was thrown away (`drop`). Rejects when it couldn't be saved.
 */
export function openChat(talk: Talk, chat?: Chat, drop = false): Promise<void> {
  const left = !drop && talk.turns.some((t) => t.state === "asking") ? saveChat(talk.docId, talk.chat, settled(talk.turns)) : Promise.resolve();
  talk.running?.abort();
  talk.running = null;
  talk.chat = chat?.id ?? crypto.randomUUID();
  change(talk, () => chat?.turns ?? []);
  return left;
}
/** Keeps what has been answered. Rejects when it couldn't be saved. */
export const keepTalk = (talk: Talk): Promise<void> => (talks.get(talk.docId) === talk ? saveChat(talk.docId, talk.chat, talk.turns) : Promise.resolve());

/** The item was left. */
export function forgetAsk(docId: string) {
  talks.get(docId)?.running?.abort();
  talks.delete(docId);
}
