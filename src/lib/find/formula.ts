// The text a formula on a page became (lib/extract/formula.ts), worked out from the HTML as text: a worker has no DOM,
// so the formula's tags are read into just enough of one.
import { formulaText } from "../extract/formula";

interface Node_ { tagName: string; children: Node_[]; textContent: string; attributes: { name: string; value: string }[]; getAttribute(name: string): string | null; getElementsByTagName(name: string): Node_[] }

const SIGNS: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0", apos: "'" };
export const decoded = (s: string): string => s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,6}));/gi, (all, dec, hex, name) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
  return code ? String.fromCodePoint(Math.min(code, 0x10ffff)) : SIGNS[name?.toLowerCase()] ?? all;
});

function node(tagName: string, attributes: Node_["attributes"]): Node_ {
  const self: Node_ = {
    tagName, attributes, children: [], textContent: "",
    getAttribute: (name) => attributes.find((a) => a.name === name)?.value ?? null,
    getElementsByTagName: () => { const out: Node_[] = [], left = [...self.children].reverse(); for (let n; (n = left.pop()); ) { out.push(n); for (let i = n.children.length - 1; i >= 0; i--) left.push(n.children[i]); } return out; },
  };
  return self;
}

const TAG = /<(\/?)([a-z][\w:-]*)((?:\s+[^\s"'=<>/]+(?:\s*=\s*"[^"]*")?)*)\s*(\/?)>/giy;
const ATTRIBUTE = /([^\s"'=<>/]+)(?:\s*=\s*"([^"]*)")?/g;

/** The formula that starts at `from`: the line of text it became, how many letters of the page it covers, and where it ends. */
export function formulaAt(html: string, from: number): { text: string; letters: number; end: number } {
  const root = node("", []), open = [root];
  let at = from, letters = 0;
  while (at < html.length) {
    if (html.charCodeAt(at) !== 60) {
      const next = html.indexOf("<", at), words = decoded(html.slice(at, next < 0 ? html.length : next));
      for (const el of open) el.textContent += words;
      letters += words.length;
      at = next < 0 ? html.length : next;
      continue;
    }
    TAG.lastIndex = at;
    const tag = TAG.exec(html);
    if (!tag) { at++; continue; }
    at = TAG.lastIndex;
    const [, closing, name, attributes, empty] = tag;
    if (closing) open.pop();
    else {
      const el = node(name, [...attributes.matchAll(ATTRIBUTE)].map((a) => ({ name: a[1], value: decoded(a[2] ?? "") })));
      open[open.length - 1].children.push(el);
      if (!empty) open.push(el);
    }
    if (open.length === 1) break;
  }
  const math = root.children[0];
  return { text: math ? formulaText(math as unknown as Element) : "", letters, end: at };
}
