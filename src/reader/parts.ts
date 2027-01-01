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

/** The room a part's pictures take at this width, as far as the page says how large they are. Small ones stand in a line of text. */
const pictures = (part: HTMLElement, width: number) => [...part.querySelectorAll("img[width][height]")].reduce((sum, p) => {
  const w = Number(p.getAttribute("width")), h = Number(p.getAttribute("height"));
  return w > 0 && h > 40 ? sum + h * Math.min(1, width / w) : sum;
}, 0);

/** Fits the estimated heights to this window, text size, typeface and spacing (after a resize or a change of appearance). */
export function fitParts(root: HTMLElement): void {
  const parts = [...root.querySelectorAll<HTMLElement>(".rd-part")];
  if (!parts.length) return;
  const css = getComputedStyle(root), fs = parseFloat(css.fontSize) || 19, lh = (parseFloat(css.lineHeight) || fs * 1.6) / fs;
  const width = root.clientWidth || 640;
  // The first guess: a letter is about 0.46 of the text size wide. Then a few long paragraphs from here on are measured
  // (not a whole part: one that isn't laid out yet only has the height that was guessed for it).
  let line = width / (fs * 0.46), space = 1.1, sample: HTMLElement[] = [];
  const here = Math.max(0, parts.findIndex((p) => p.getBoundingClientRect().bottom > 0));
  for (let i = here; i < parts.length && sample.length < 3; i++) sample = [...parts[i].querySelectorAll("p")].filter((p) => (p.textContent || "").length > line * 3).slice(0, 12);
  const letters = sample.reduce((n, p) => n + (p.textContent || "").length, 0);
  const lines = sample.reduce((n, p) => n + p.getBoundingClientRect().height / (fs * lh) - HALF, 0);
  if (lines > 5) { line = letters / lines; space = parseFloat(getComputedStyle(sample[0]).marginBottom) / fs || 0; }
  root.style.setProperty("--rd-line", line.toFixed(2));
  root.style.setProperty("--rd-lh", lh.toFixed(3));
  root.style.setProperty("--rd-gap", (space + HALF * lh).toFixed(2));
  for (const p of parts) { const px = pictures(p, width); if (px) p.style.setProperty("--p", `${Math.round(px)}px`); }
}
/** The last line of a paragraph is half empty, on average. */
const HALF = 0.5;
