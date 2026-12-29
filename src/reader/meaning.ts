// Asks for a short, simple explanation of the selected words, as they are used in their sentence.
// Only the words, the sentence and part of the paragraph are sent, never the whole book.
import { askAi, type AiErrorCode } from "../lib/ai";
import { aiProblem } from "../ui/notesAi";

/** A longer selection is a passage, not a word or phrase, so nothing is sent. */
export const MEANING_MAX_CHARS = 400;
const NEARBY_CHARS = 1500;
const TIMEOUT_MS = 30_000;

const PROMPT =
  "Explain the selected words to someone reading a book, as they are used in this sentence. Use very simple everyday English. " +
  "Reply in plain text with one or two short sentences, under 50 words. No Markdown, heading or introduction. " +
  "Use your general knowledge of English and do not mention where the meaning comes from. " +
  "If it is an idiom or old-fashioned phrase, say what it really means. If the meaning is unclear, say so.";

export interface MeaningRequest {
  text: string;
  sentence: string;
  paragraph: string;
  /** The book or article's title. */
  title: string;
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

/** Never throws. */
export async function explainMeaning({ text, sentence, paragraph, title }: MeaningRequest): Promise<MeaningResult> {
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
        prompt: PROMPT,
        context: [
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
