// "Read the answer aloud", with the reader's voice and speed. A voice that sends the words to the company that makes
// it speaks only when the person picked it, as for the item's own text.
import { withoutMarks } from "../../lib/cited";
import { voicesFor } from "../narrator";

/** An answer as it would be read out: without its marks and the signs of Markdown, a line at a time. */
export const spokenAnswer = (answer: string): string[] =>
  withoutMarks(answer).replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`#>|]+/g, " ").split("\n").map((l) => l.replace(/^\s*[-•]\s+/, "").replace(/\s+/g, " ").trim()).filter((l) => /[\p{L}\p{N}]/u.test(l));

/** The voice to use, or null when the only ones there send the text away and none of them was picked. */
export function voiceName(lang: string, picked: string): string | null {
  const all = voicesFor(speechSynthesis.getVoices(), lang, navigator.language);
  if (!all.length) return picked;
  const v = all.find((x) => x.name === picked) ?? all.find((x) => x.localService);
  return v ? v.name : null;
}
