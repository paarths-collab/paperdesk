// What the search is about, as it stands in the address: a search can be linked, and Back goes back to the one before.
import { KINDS, type Kind, type Scope } from "../../lib/find";
import { readQuery } from "../../lib/find/match";
import { hrefFor } from "../router";

export interface View { q: string; kind: Kind | "all"; scope: Scope }
const PARTS = ["item", "folder", "genre", "tag", "author", "meaning"] as const;
/** The most letters of a search. It is enough for a whole sentence, and a pasted page doesn't fill the address and the screen. */
export const LONGEST = 300;

export function viewOf(params: URLSearchParams): View {
  const kind = params.get("kind") as Kind, scope: Scope = {};
  for (const part of PARTS) { const value = params.get(part); if (value) scope[part] = value; }
  return { q: (params.get("q") || "").trim().slice(0, LONGEST).trim(), kind: KINDS.includes(kind) ? kind : "all", scope };
}

/** The link to a search. What is left out isn't in the address. */
export function linkTo({ q = "", kind = "all", scope = {} }: Partial<View>): string {
  const params: Record<string, string> = {};
  if (q.trim()) params.q = q.trim();
  if (kind !== "all") params.kind = kind;
  for (const part of PARTS) if (scope[part]) params[part] = scope[part];
  return hrefFor.explore(params);
}

export const isScoped = (scope: Scope) => PARTS.some((part) => scope[part]);
/** Is there anything to look for? Without words (a first quotation mark is none yet) and without a part of the library
 *  there are ways to look around. */
export const asks = (view: View) => readQuery(view.q).length > 0 || isScoped(view.scope);
