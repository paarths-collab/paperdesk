// Asks for a short, simple explanation of the selected words, as they are used in their sentence.
// Only the words, the sentence and part of the paragraph are sent, never the whole book. The reader asks through
// askMeaning, which first makes sure that anything may be sent at all.
import { askAi, OFFLINE_MESSAGE, type AiErrorCode } from "../lib/ai";
import { articleContext, CHECKING, KEPT_AWAY, type Share } from "../lib/aiContext";
import { aiHold } from "../lib/aiHold";
import { looseDoc } from "../lib/feeds/loose";
import { isOnline } from "../lib/online";
import { getDoc, getSettings } from "../lib/repo";
import { aiProblem } from "../ui/notesAi";

/** A longer selection is a passage, not a word or phrase, so nothing is sent. */
export const MEANING_MAX_CHARS = 400;
const NEARBY_CHARS = 1500;
const TIMEOUT_MS = 30_000;

const HOW =
  "Use very simple everyday English. " +
  "Reply in plain text with one or two short sentences, under 50 words. No Markdown, heading or introduction. " +
  "Use your general knowledge of English and do not mention where the meaning comes from. " +
  "If it is an idiom or old-fashioned phrase, say what it really means. If the meaning is unclear, say so.";
const PROMPT = `Explain the selected words to someone reading a book, as they are used in this sentence. ${HOW}`;
/** For "My selection": the sentence isn't sent, so none is spoken of. */
const ALONE = `Explain the selected words to someone reading a book. ${HOW}`;

export interface MeaningRequest {
  text: string;
  sentence: string;
  paragraph: string;
  /** The book or article's title. */
  title: string;
  /** The heading the words are under. */
  section?: string;
}
/** Failures come back as a plain message to show; `retry` says whether trying again could help. */
export type MeaningResult = { ok: true; meaning: string } | { ok: false; code: AiErrorCode; message: string; retry: boolean };

/** At most NEARBY_CHARS of `whole`, with position `at` in the middle. */
function around(whole: string, at: number): string {
  const start = Math.max(0, Math.min(at - NEARBY_CHARS / 2, whole.length - NEARBY_CHARS));
  return whole.slice(start, start + NEARBY_CHARS);
}

function failure(err: unknown): MeaningResult {
  const { message, retry } = aiProblem(err);
  const code = (err as { code?: unknown } | null)?.code;
  return { ok: false, code: typeof code === "string" ? (code as AiErrorCode) : "server", message, retry };
}

/**
 * What the reader's Meaning button does. The item and the settings are read again here, as the words are about to
 * go: AI switched off, an item kept away from it (here, in another tab or on another device) and no connection all
 * mean that nothing is sent. Never throws.
 */
export async function askMeaning(docId: string, request: Omit<MeaningRequest, "title">): Promise<MeaningResult> {
  const no = (code: AiErrorCode, message: string, retry = false): MeaningResult => ({ ok: false, code, message, retry });
  try {
    const doc = (await getDoc(docId)) ?? (await looseDoc(docId));
    if (!doc) return no("server", "This item isn’t in your library any more, so nothing was sent.");
    const hold = await aiHold(doc);
    if (hold) return no("away", hold === "away" ? KEPT_AWAY : CHECKING, hold === "checking");
    const { ai } = await getSettings();
    if (!ai.enabled) return failure({ code: "off" });
    if (!isOnline()) return no("network", OFFLINE_MESSAGE, true);
    return await explainMeaning({ ...request, title: doc.title }, ai.share);
  } catch {
    return no("server", "Couldn’t read this item or your settings, so nothing was sent.", true);
  }
}

/** Sends the request. `share` is the person's choice in Settings → Privacy. Never throws. */
export async function explainMeaning({ text, sentence, paragraph, title, section }: MeaningRequest, share: Share = "all"): Promise<MeaningResult> {
  const words = text.trim();
  if (words.length > MEANING_MAX_CHARS) {
    return { ok: false, code: "too-long", message: "That’s a long selection. Select a shorter part, or use Ask AI under More.", retry: false };
  }
  // The same words can appear twice in a paragraph, so look for the sentence first.
  const inSentence = Math.max(0, sentence.indexOf(words));
  const sentenceAt = sentence ? paragraph.indexOf(sentence) : -1;
  const inParagraph = sentenceAt >= 0 ? sentenceAt + inSentence : Math.max(0, paragraph.indexOf(words));

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answer = await Promise.race([
      askAi({
        task: "ask",
        prompt: share === "passage" ? ALONE : PROMPT,
        // "My selection": only the words, under their heading or title, exactly as Explain sends them.
        context: share === "passage" ? articleContext(share, { title, text: "", passage: { text: words, section } }) : [
          { label: "Selected words", text: words },
          { label: "Sentence", text: around(sentence, inSentence) },
          { label: "Paragraph", title, text: around(paragraph, inParagraph) },
        ],
        // Fixed here, so a saved Deeper setting can't make every lookup slow or costly.
        model: "quick",
        effort: "none",
        engine: "openai",
        web: false,
        signal: controller.signal,
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => { reject({ code: "network" }); controller.abort(); }, TIMEOUT_MS);
      }),
    ]);
    const meaning = answer.text.trim();
    // Half an answer would be saved as the word's meaning, so it counts as no answer.
    if (!meaning || answer.incomplete) return failure({ code: "server" });
    return { ok: true, meaning };
  } catch (e) {
    return failure(e);
  } finally {
    clearTimeout(timer);
  }
}
