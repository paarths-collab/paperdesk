// The AI as the parts of the reader use it: can it be asked now, and what may go along. Everything about an item is put
// together by articleContext, so the choice in Settings → Privacy always holds.
import { OFFLINE_MESSAGE, useAiSettings, type AiContext } from "../lib/ai";
import { articleContext, KEPT_AWAY, type Reading, type Share } from "../lib/aiContext";
import { useOnline } from "../lib/online";
import { hrefFor } from "../ui/router";
import { useReader } from "./reader";

export interface AiHelp {
  /** It is switched on, the server has a key, there is a connection, and this item isn't kept away from it. */
  ready: boolean;
  /** Why not, in a few words ("" when it is). */
  why: string;
  /** The person keeps this item away from AI: its own page, where that can be changed. "" otherwise. */
  away: string;
  share: Share;
  /** More than the words someone picked may be sent (a section, what was read so far). */
  mayReadAlong: boolean;
  /** The material for a request about this item. */
  context(about?: Omit<Reading, "title" | "text" | "noAi"> & { text?: string }): AiContext[];
}
export function useAiHelp(): AiHelp {
  const { doc, api } = useReader(), ai = useAiSettings(), online = useOnline();
  const ready = ai.enabled && ai.available && online && !doc.noAi, away = ai.enabled && !!doc.noAi;
  return {
    ready, share: ai.share, mayReadAlong: ai.share !== "passage", away: away ? hrefFor.item(doc.id, { tab: "edit" }) : "",
    why: ready ? "" : !ai.enabled ? "AI is switched off in Settings." : away ? KEPT_AWAY : online ? "AI isn’t set up on this Paperdesk’s server." : OFFLINE_MESSAGE,
    context: ({ text, ...about } = {}) => articleContext(ai.share, { title: doc.title, text: text ?? (api?.text() || doc.text), ...about, noAi: doc.noAi }),
  };
}
