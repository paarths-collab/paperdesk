// Very long items open quickly and scroll smoothly because the page is cut into parts that the browser doesn't
// lay out until they come near the window (content-visibility). The words, their order and their text offsets are
// the same, so highlights and places fit. Until a part has been laid out its height is estimated from its text.

/** Characters of text from which the page is cut into parts. */
export const PARTS_FROM = 80_000;
const PER_PART = 40;

/** The same HTML, with every ~40 blocks in a <div class="rd-part">. Short items are returned as they are. */
export function inParts(html: string): string {
  if (html.length < PARTS_FROM) return html;
  const box = document.createElement("template");
  box.innerHTML = html;
  // Books can hold everything in one or two wrappers: the parts are made inside the one with the words.
  let from: ParentNode & Node = box.content;
  while (from.childElementCount === 1 && /^(DIV|SECTION|ARTICLE|MAIN)$/.test(from.firstElementChild!.tagName) && !/\S/.test(ownText(from))) from = from.firstElementChild!;
  if ((box.content.textContent || "").length < PARTS_FROM || from.childElementCount < PER_PART * 2) return html;
  const nodes = [...from.childNodes], parts: HTMLElement[] = [];
  let part: HTMLElement | null = null, blocks = 0;
  const close = () => {
    if (!part) return;
    part.style.setProperty("--n", String((part.textContent || "").length));
    part.style.setProperty("--b", String(blocks));
    parts.push(part);
    part = null; blocks = 0;
  };
  nodes.forEach((node, k) => {
    // Cut between two paragraphs: nothing about their spacing changes there.
    if (blocks >= PER_PART && node.nodeName === "P" && nodes.slice(Math.max(0, k - 2), k).some((x) => x.nodeName === "P")) close();
    part ??= Object.assign(document.createElement("div"), { className: "rd-part" });
    part.append(node);
    if (node.nodeType === 1) blocks++;
  });
  close();
  (from as ParentNode).append(...parts);
  return box.innerHTML;
}
const ownText = (n: Node) => [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join("");

/** Fits the estimated heights to this window, text size and typeface (after a resize or a change of appearance). */
export function fitParts(root: HTMLElement): void {
  const part = root.querySelector<HTMLElement>(".rd-part");
  if (!part) return;
  const css = getComputedStyle(root), fs = parseFloat(css.fontSize) || 19, lh = (parseFloat(css.lineHeight) || fs * 1.6) / fs;
  const width = root.clientWidth || 640;
  // About 0.46 of the text size per letter; then checked against a part that is on the page.
  let line = width / (fs * 0.46);
  const seen = [...root.querySelectorAll<HTMLElement>(".rd-part")].find((p) => { const r = p.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
  if (seen) {
    const n = Number(seen.style.getPropertyValue("--n")), b = Number(seen.style.getPropertyValue("--b"));
    const lines = (seen.getBoundingClientRect().height - b * fs * BLOCK_GAP) / (fs * lh);
    if (lines > 5 && n / lines > 5) line = n / lines;
  }
  root.style.setProperty("--rd-line", line.toFixed(2));
  root.style.setProperty("--rd-lh", lh.toFixed(3));
}
/** Space after a paragraph plus, on average, the half-empty last line, in text sizes (as in reader.css). */
const BLOCK_GAP = 1.1;
