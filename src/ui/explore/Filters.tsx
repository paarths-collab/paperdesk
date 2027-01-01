// What to look at: one kind of result, one meaning, one part of the library. Each choice is a link, so Back undoes it.
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { KINDS, type Found, type Kind } from "../../lib/find";
import { flatten } from "../../lib/folders";
import { labelOf } from "../../lib/meanings";
import { canonColor, HL_COLORS } from "../../lib/palette";
import { useSettings } from "../common";
import { UNFILED, useFolders } from "../Folders";
import { Icon } from "../icons";
import { navigate } from "../router";
import { linkTo, type View } from "./address";
import { countOf } from "./useResults";

const NAMES: Record<Kind, string> = { items: "Items", inside: "Inside items", highlights: "Highlights", notes: "Notes", cards: "Flashcards and actions" };

/** The kinds that something was found of and, for highlights, their meanings. */
export function Kinds({ view, found }: { view: View; found: Found | null }) {
  const { scope, kind } = view, { meanings } = useSettings(), meaning = canonColor(scope.meaning || "");
  const kinds = KINDS.filter((k) => k === kind || (found && countOf(found, k, view) > 0));
  const colors = kind === "highlights" || meaning ? HL_COLORS.filter((c) => found?.colors[c.id] || meaning === c.id) : [];
  return <>
    {!meaning && (
      <Row label="Kind of result" choice={`${kind} of ${kinds}`}>
        {(kinds.length > 1 || kind !== "all") && <>
          <Chip on={kind === "all"} href={linkTo({ ...view, kind: "all" })}>All</Chip>
          {kinds.map((k) => <Chip key={k} on={kind === k} href={linkTo({ ...view, kind: k })} n={found && countOf(found, k, view)}>{k === "inside" && scope.item ? "Passages" : NAMES[k]}</Chip>)}
        </>}
      </Row>
    )}
    {(meaning || colors.length > 1) && (
      <Row label="Meaning of the highlight" choice={`${meaning} of ${colors.map((c) => c.id)}`}>
        <Chip on={!meaning} href={linkTo({ ...view, scope: { ...scope, meaning: undefined } })}>All highlights</Chip>
        {colors.map((c) => (
          <Chip key={c.id} on={meaning === c.id} href={linkTo({ ...view, scope: { ...scope, meaning: c.id } })} n={found && (found.colors[c.id] || 0)}>
            <span className="xp-dot" style={{ "--c": `var(--sw-${c.id})` } as CSSProperties} />{labelOf(c.id, meanings)}
          </Chip>
        ))}
      </Row>
    )}
  </>;
}
function Chip({ on, href, n, children }: { on: boolean; href: string; n?: number | null; children: ReactNode }) {
  return <a className="chip" href={href} aria-current={on ? "true" : undefined}>{children}{n != null && <span className="n">{n}</span>}</a>;
}
/** A row of choices. On a phone it can be wider than the screen: then the one that is chosen is brought into view when the
 *  choice changes. Until then the row stays where it was pushed to, however much is found. */
function Row({ label, choice, children }: { label: string; choice: string; children: ReactNode }) {
  const row = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = row.current!, on = el.querySelector<HTMLElement>("[aria-current]");
    if (on && (on.offsetLeft < el.scrollLeft || on.offsetLeft + on.offsetWidth > el.scrollLeft + el.clientWidth)) el.scrollLeft = on.offsetLeft - 20;
  }, [choice]);
  return <nav className="xp-chips xp-kinds" aria-label={label} ref={row}>{children}</nav>;
}

/** The part of the library that is looked in, when it isn't a folder. */
function partOf({ scope }: View, found: Found | null): string {
  if (scope.item) return found?.within ? `Only in “${found.within}”` : found?.done ? "Only in an item that is gone" : "Only in one item";
  if (scope.genre) return `Genre: ${scope.genre}`;
  if (scope.tag) return `Tag: ${scope.tag}`;
  return scope.author ? `By ${scope.author}` : "";
}
/** Where to look: a folder can be chosen; an item, genre, tag or author can be left again. */
export function Where({ view, found }: { view: View; found: Found | null }) {
  const { scope } = view, { tree } = useFolders(), part = partOf(view, found), folders = flatten(tree);
  const wide = { ...view, scope: { meaning: scope.meaning } };
  if (part) return <a className="chip xp-part" href={linkTo(wide)} aria-label={`${part}. Look everywhere instead`} title="Look everywhere instead"><span dir="auto">{part}</span><Icon name="x" /></a>;
  if (!folders.length && !scope.folder) return null;
  return (
    <select className="xp-folder" aria-label="Where to look" value={scope.folder || ""} onChange={(e) => navigate(linkTo({ ...wide, scope: { ...wide.scope, folder: e.target.value } }))}>
      <option value="">In all folders</option>
      {folders.map(({ folder, depth }) => <option key={folder.id} value={folder.id}>{"\u00a0\u00a0".repeat(depth)}{folder.name}</option>)}
      <option value={UNFILED}>Not in a folder</option>
      {scope.folder && scope.folder !== UNFILED && !tree.byId.has(scope.folder) && <option value={scope.folder}>A folder that is gone</option>}
    </select>
  );
}
