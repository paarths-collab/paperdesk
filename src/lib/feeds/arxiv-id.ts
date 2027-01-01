// Knowing an arXiv address by sight. On its own, so that the Add screen doesn't carry the rest.
const NEW_ID = String.raw`\d{4}\.\d{4,5}(?:v\d+)?`, OLD_ID = String.raw`[a-z-]+(?:\.[A-Z]{2})?\/\d{7}(?:v\d+)?`;
const ADDRESS = new RegExp(String.raw`^(?:https?:\/\/)?(?:www\.|export\.)?arxiv\.org\/(?:abs|pdf|html|format)\/(${NEW_ID}|${OLD_ID})(?:\.pdf)?\/?(?:[?#].*)?$`, "i");
const NAMED = new RegExp(String.raw`^arxiv:\s*(${NEW_ID}|${OLD_ID})$`, "i");

/** The paper an address or "arXiv:…" means, or "". A bare number counts when it has the form of an id. */
export function arxivId(typed: string): string {
  const t = typed.trim();
  return ADDRESS.exec(t)?.[1] ?? NAMED.exec(t)?.[1] ?? (new RegExp(`^${NEW_ID}$`).test(t) ? t : "");
}
