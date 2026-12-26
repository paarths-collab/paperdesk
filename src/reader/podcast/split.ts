// A line in pieces a browser's voice can manage (some stop by themselves in a long one): sentences, and long ones at a comma.
import { sentences } from "../../lib/sentences";

export function splitLine(text: string, lang = "", size = 180): string[] {
  const out: string[] = [];
  for (const [a, b] of sentences(text, lang || undefined)) {
    let rest = text.slice(a, b);
    while (rest.length > size) {
      const comma = rest.lastIndexOf(", ", size), space = rest.lastIndexOf(" ", size), at = comma > size / 3 ? comma + 1 : space > 0 ? space : size;
      out.push(rest.slice(0, at).trim());
      rest = rest.slice(at).trim();
    }
    if (rest) out.push(rest);
  }
  return out.length ? out : [text];
}
