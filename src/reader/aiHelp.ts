// The AI as the parts of the reader use it: can it be asked now, and what may go along. Everything about an item is put
// together by articleContext, so the choice in Settings → Privacy always holds.
import { OFFLINE_MESSAGE, useAiSettings, type AiContext } from "../lib/ai";
import { articleContext, canSpoil, CHECKING, KEPT_AWAY, type Reading, type Share } from "../lib/aiContext";
import { useAiHold } from "../lib/aiHold";
import { useOnline } from "../lib/online";
import { wordsOf } from "../lib/words";
import { hrefFor } from "../ui/router";
import { readSoFar } from "./passage";
import { useReader } from "./reader";
import { unitsOf } from "./units";

export interface AiHelp {
  /** It is switched on, the server isn't known to lack a key, there is a connection, and this item isn't kept away from it. */
  ready: boolean;
  /** Why not, in a few words ("" when it is). */
  why: string;
  /** The person keeps this item away from AI: its own page, where that can be changed. "" otherwise. */
  away: string;
  share: Share;
  /** More than the words someone picked may be sent (a section, what was read so far). */
  mayReadAlong: boolean;
  /** For a story: how far a question may go (a place in the page's text). `end` is where the words asked about stop. Undefined for anything else. */
  readTo(end?: number): number | undefined;
  /** Picked words as they are read and sent (rows and lines apart), for showing them too. */
  words<P extends NonNullable<Reading["passage"]>>(passage: P): P;
  /** The material for a request about this item. `at`, `upTo` and the passage's start are places in the page's text, or in `text` when that is given. */
  context(about?: Omit<Reading, "title" | "text" | "noAi"> & { text?: string }): AiContext[];
}
const SHARES: readonly Share[] = ["passage", "part", "all"];
const stricter = (a: Share, b: Share) => SHARES[Math.min(SHARES.indexOf(a), SHARES.indexOf(b))];
export function useAiHelp(): AiHelp {
  const reader = useReader(), { doc, api, settings } = reader, ai = useAiSettings(), online = useOnline();
  // The reader's own settings were read before anything was drawn, while the hook starts with a guess: what either of
  // the two forbids is forbidden.
  const enabled = settings.ai.enabled && ai.enabled, share = stricter(settings.ai.share, ai.share);
  const hold = useAiHold(doc), ready = enabled && (ai.available || !!ai.unknown) && online && !hold, away = enabled && hold === "away";
  const readTo = (end?: number) => {
    if (!api || !canSpoil(doc)) return undefined;
    // They are looking at the words they ask about, so the paragraph those end in has been read.
    const block = end === undefined ? null : unitsOf(api).blockAt(Math.max(0, end - 1));
    return Math.max(readSoFar(reader), end ?? 0, block && block.start < end! ? block.end : 0);
  };
  /** The words picked, as they are read: the page's own text runs cells and lines together. */
  const words = <P extends NonNullable<Reading["passage"]>>(p: P): P => {
    const from = api && p.start !== undefined ? api.text().indexOf(p.text, p.start) : -1;
    return from >= 0 && from - p.start! < 20 ? { ...p, text: wordsOf(api!.root, from, from + p.text.length) || p.text } : p;
  };
  return {
    ready, share, readTo, words, mayReadAlong: share !== "passage", away: away ? hrefFor.item(doc.id, { tab: "edit" }) : "",
    why: ready ? "" : !enabled ? "AI is switched off in Settings." : away ? KEPT_AWAY : hold ? CHECKING : online ? "AI isn’t set up on this Paperdesk’s server." : OFFLINE_MESSAGE,
    context: ({ text, at, upTo, passage, ...more } = {}) => {
      let about = { text: text ?? doc.text, at, upTo, passage: passage && words(passage) };
      if (text === undefined && api && share !== "passage" && !hold) {
        const place = (x: number | undefined) => (x === undefined ? undefined : wordsOf(api.root, 0, x).length);
        const end = passage?.start === undefined ? undefined : passage.start + passage.text.length;
        about = { text: wordsOf(api.root), at: place(at), upTo: place(upTo ?? readTo(end)), passage: about.passage && { ...about.passage, start: place(passage!.start) } };
      }
      return articleContext(share, { ...more, ...about, title: doc.title, noAi: !!hold });
    },
  };
}
