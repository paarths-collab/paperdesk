// The AI as the parts of the reader use it: can it be asked now, and what may go along. Everything about an item is put
// together by articleContext, so the choice in Settings → Privacy always holds.
import { useAiSettings, type AiContext } from "../lib/ai";
import { articleContext, KEPT_AWAY, type Reading, type Share } from "../lib/aiContext";
import { useReader } from "./reader";

export interface AiHelp {
  /** It is switched on, the server has a key, and this item isn't kept away from it. */
  ready: boolean;
  /** Why not, in a few words ("" when it is). */
  why: string;
  share: Share;
  /** More than the words someone picked may be sent (a section, what was read so far). */
  mayReadAlong: boolean;
  /** The material for a request about this item. */
  context(about?: Omit<Reading, "title" | "text" | "noAi"> & { text?: string }): AiContext[];
}
export function useAiHelp(): AiHelp {
  const { doc, api } = useReader(), ai = useAiSettings(), ready = ai.enabled && ai.available && !doc.noAi;
  return {
    ready, share: ai.share, mayReadAlong: ai.share !== "passage",
    why: ready ? "" : !ai.enabled ? "AI is switched off in Settings." : doc.noAi ? KEPT_AWAY : "AI isn’t set up on this Paperdesk’s server.",
    context: ({ text, ...about } = {}) => articleContext(ai.share, { title: doc.title, text: text ?? (api?.text() || doc.text), ...about, noAi: doc.noAi }),
  };
}
