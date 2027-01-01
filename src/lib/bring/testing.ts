// For tests: what one piece of text is read as, with the books of the same name joined as on the screen.
import { leaveEmpty, readText } from "./detect";
import { joinBooks } from "./match";
import { emptyRead, type Read, type Source } from "./types";

export function detectAll(name: string, text: string, hint?: Source): Read {
  const read = readText(name, text, hint);
  if (typeof read === "string") return { ...emptyRead(), notes: [read] };
  const kept = leaveEmpty(read);
  return { ...kept, books: joinBooks(kept.books) };
}
