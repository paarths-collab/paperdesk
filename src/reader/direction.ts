// Which way an item and each of its paragraphs run. Going by the very first letter (dir="auto") on the whole article
// turns an Arabic book that opens with "HTML" left to right from beginning to end, and every Hebrew paragraph in an
// English article. The item goes by most of its letters; a paragraph in the other script is told so itself. Only
// attributes are added: the words, and so every place in the text, stay as they are.
import { itemIsRightToLeft, RIGHT_TO_LEFT } from "./full/letters";

export type Direction = "ltr" | "rtl";
const BLOCKS = "p, h1, h2, h3, h4, h5, h6, ul, ol, li, blockquote, dt, dd, table, td, th, figcaption";

/** A title or another line beside the item's text. */
export const lineDirection = (line: string, item: Direction): Direction | "auto" => (item === "rtl" && RIGHT_TO_LEFT.test(line) ? "rtl" : "auto");

/** The item's HTML with the direction on the paragraphs that run the other way, and the direction of the whole. */
export function directed(html: string): { html: string; dir: Direction } {
  // Most items have no such letter at all and are left alone.
  if (!RIGHT_TO_LEFT.test(html)) return { html, dir: "ltr" };
  const box = document.createElement("template");
  box.innerHTML = html;
  const dir: Direction = itemIsRightToLeft(box.content.textContent || "") ? "rtl" : "ltr";
  for (const el of box.content.querySelectorAll(BLOCKS)) {
    if (el.hasAttribute("dir")) continue;
    const words = el.textContent || "", around = el.parentElement?.closest("[dir]")?.getAttribute("dir") || dir;
    // Among right-to-left text, only a paragraph without one such letter runs the other way ("Python للجميع" doesn't).
    const own = !/\p{L}/u.test(words) ? around : around === "rtl" ? (RIGHT_TO_LEFT.test(words) ? "rtl" : "ltr") : itemIsRightToLeft(words) ? "rtl" : "ltr";
    if (own !== around) el.setAttribute("dir", own);
  }
  return { html: box.innerHTML, dir };
}
