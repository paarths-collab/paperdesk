// A highlight's words for people to read. `text` is cut from the item's text, which has nothing between two
// paragraphs, list items, lines or cells, and finding the passage again depends on that. `words` has the breaks.
import type { Highlight } from "./types";

const bare = (s: string) => s.replace(/\s+/g, "");

/** The words as they are read. `words` that no longer go with `text` (the passage was found anew) are passed over. */
export const passageWords = (h: Pick<Highlight, "text" | "words">): string => (h.words && bare(h.words) === bare(h.text) ? h.words : h.text);
