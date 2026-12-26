// Words that stand beside the item's own without becoming part of it: an element of our own after each paragraph, its
// words in a shadow tree. textContent, ranges and tree walkers don't look in there, so every place in the text,
// copying, search, highlights and reading aloud of the original stay exactly as they were.
import type { KitApi } from "../kit";

const STYLE = `/* (!important: the page’s own reset would otherwise take the space away.) */
:host{display:block;margin:-.4em 0 1.4em!important;padding-inline-start:.7em!important;border-inline-start:2px solid var(--rule)!important;cursor:default}
:host([data-folded]){margin-top:0!important;border-inline-start-color:var(--accent)!important}
:host([data-said]){background:var(--accent-soft)}
p{margin:0;color:var(--ink);overflow-wrap:break-word;white-space:pre-line}
:host(:not([data-folded])) p{color:var(--muted)}
button{all:unset;display:inline-flex;align-items:center;min-height:44px;cursor:pointer;color:var(--accent);font:500 14px/1.3 var(--ui-font)}
button:focus-visible{outline:2px solid var(--accent)}
[hidden]{display:none}`;
const TAG = "rd-beside";
/** Lists take only their items, so for these the words go inside. */
const INSIDE = /^(LI|DT|DD)$/;
export const FOLDED = "data-rd-folded";

export interface Words {
  text: string;
  lang: string;
  /** The original is folded away, with a button that brings it back. */
  folded: boolean;
}

export function besideOf(block: Element): HTMLElement | null {
  const el = INSIDE.test(block.tagName) ? block.lastElementChild : block.nextElementSibling;
  return el?.tagName.toLowerCase() === TAG ? (el as HTMLElement) : null;
}

/** Shows these words beside a paragraph (again changes what is there). `onShow`: the button that unfolds the original. */
export function put(api: KitApi, block: Element, words: Words, onShow: () => void): HTMLElement {
  const back = api.holdPlace();
  let host = besideOf(block);
  if (!host) {
    host = block.ownerDocument.createElement(TAG);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${STYLE}</style><p dir="auto"></p><button type="button">Show the original</button>`;
    // A press here is about these words: it moves no guide and marks nothing.
    host.addEventListener("click", (e) => e.stopPropagation());
    if (INSIDE.test(block.tagName)) block.append(host); else block.after(host);
  }
  const root = host.shadowRoot!, p = root.querySelector("p")!, button = root.querySelector("button")!;
  p.textContent = words.text;
  p.lang = words.lang;
  button.hidden = !words.folded;
  button.onclick = onShow;
  host.toggleAttribute("data-folded", words.folded);
  // A list item holds the words, so it can't be taken away whole: its own letters are made to take no room.
  if (INSIDE.test(block.tagName) && words.folded && !block.hasAttribute(FOLDED)) host.style.fontSize = getComputedStyle(block).fontSize;
  else if (!words.folded) host.style.fontSize = "";
  block.toggleAttribute(FOLDED, words.folded);
  back();
  return host;
}

export function take(api: KitApi, block: Element): void {
  const back = api.holdPlace();
  besideOf(block)?.remove();
  block.removeAttribute(FOLDED);
  back();
}
export function takeAll(api: KitApi): void {
  if (!api.root.querySelector(TAG)) return;
  const back = api.holdPlace();
  api.root.querySelectorAll(TAG).forEach((el) => el.remove());
  api.root.querySelectorAll(`[${FOLDED}]`).forEach((el) => el.removeAttribute(FOLDED));
  back();
}
