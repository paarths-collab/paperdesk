// Where a link to an item, a note or an idea leads.
import { hrefFor } from "../router";

export const linkHref = (t: { kind: string; id: string }): string =>
  t.kind === "item" ? hrefFor.item(t.id) : t.kind === "note" ? hrefFor.notes(t.id) : hrefFor.map({ c: t.id });
