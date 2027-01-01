// What a search found, grouped by what it is. Every result is a link to the very place.
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { KINDS, type CardHit, type FolderHit, type Found, type HighlightHit, type InsideHit, type ItemHit, type Kind, type NoteHit, type PlaceHit } from "../../lib/find";
import { labelOf } from "../../lib/meanings";
import { useSettings, otherLang } from "../common";
import { folderHref } from "../Folders";
import { Icon } from "../icons";
import { hrefFor } from "../router";
import { linkTo, type View } from "./address";
import { facts, ItemLine, Marked, noun, Thumb } from "./bits";
import { countOf, PAGE } from "./useResults";

const TITLES: Record<Kind, string> = { items: "Items", inside: "Inside your items", highlights: "Your highlights", notes: "Your notes", cards: "Flashcards and actions" };
const ALL: Record<Kind, (n: number) => string> = {
  items: (n) => `Show all ${n} items`, inside: (n) => `Show all ${n} items with these words`, highlights: (n) => `Show all ${n} highlights`,
  notes: (n) => `Show all ${n} notes`, cards: (n) => `Show all ${n} flashcards and actions`,
};

interface Props { view: View; found: Found; looking: boolean; onMore: () => void }
export function Results(props: Props) {
  const { view, found } = props, kinds = KINDS.filter((k) => (view.kind === "all" || view.kind === k) && countOf(found, k, view) > 0);
  return <>{kinds.map((kind) => <Group key={kind} kind={kind} {...props} />)}</>;
}

/** When more is shown, reading goes on at the first new result: the button that was pressed is further down now, or gone.
 *  Whoever went somewhere else in the meantime (back to the field, say) is left alone. */
function useGoingOn(looking: boolean) {
  const group = useRef<HTMLElement>(null), from = useRef(-1), rows = () => group.current!.querySelectorAll<HTMLElement>("a[data-hit]");
  useEffect(() => {
    if (looking || from.current < 0) return;
    const at = document.activeElement, next = rows()[from.current];
    if (!at || at === document.body || group.current!.contains(at)) next?.focus({ preventScroll: true });
    from.current = -1;
  }, [looking]);
  return { group, goOn: () => { from.current = rows().length; } };
}

function Group({ kind, view, found, looking, onMore }: Props & { kind: Kind }) {
  const { group, goOn } = useGoingOn(looking);
  const total = countOf(found, kind, view), one = kind === "inside" && view.scope.item ? found.inside.hits[0] : null;
  const left = one ? one.total - one.places.length : found[kind].total - found[kind].hits.length;
  const id = `xp-${kind}`;
  return (
    <section className="xp-group" aria-labelledby={id} ref={group}>
      <h2 id={id} tabIndex={-1}>{one ? "Passages" : TITLES[kind]}</h2>
      {one ? <Passages hit={one} index /> : <ul>{rowsOf(kind, view, found)}</ul>}
      {left > 0 && (view.kind === kind
        ? <button type="button" className="xp-more" data-hit onClick={() => { goOn(); onMore(); }}>{looking ? "Looking…" : `Show ${Math.min(left, PAGE)} more`}</button>
        : <a className="xp-more" data-hit href={linkTo({ ...view, kind })}>{one ? `Show all ${total} passages` : ALL[kind](total)}</a>)}
    </section>
  );
}

function rowsOf(kind: Kind, view: View, found: Found): ReactNode {
  switch (kind) {
    case "items": return <>
      {found.folders.map((f) => <li key={"f" + f.id}><FolderRow hit={f} /></li>)}
      {found.items.hits.map((h) => <li key={h.id}><ItemRow hit={h} /></li>)}
    </>;
    case "inside": return found.inside.hits.map((h) => <li key={h.id}><InsideRows hit={h} view={view} /></li>);
    case "highlights": return found.highlights.hits.map((h) => <li key={h.id}><HighlightRow hit={h} /></li>);
    case "notes": return found.notes.hits.map((h) => <li key={h.id}><NoteRow hit={h} /></li>);
    case "cards": return found.cards.hits.map((h) => <li key={h.id}><CardRow hit={h} /></li>);
  }
}

const Label = ({ pieces }: { pieces: ItemHit["label"] }) => (pieces.length ? <span className="xp-label"><Icon name="tag" /><Marked pieces={pieces} /></span> : null);

function FolderRow({ hit }: { hit: FolderHit }) {
  const where = hit.path.split(" / ").slice(0, -1).join(" / ");
  return (
    <a className="xp-row" data-hit href={folderHref(hit.id)}>
      <span className="xp-icon"><Icon name="folder" /></span>
      <span className="xp-body"><b dir="auto"><Marked pieces={hit.name} /></b><small>Folder{where && ` in ${where}`} · {hit.n} {hit.n === 1 ? "item" : "items"}</small></span>
    </a>
  );
}
function ItemRow({ hit }: { hit: ItemHit }) {
  return (
    <a className="xp-row" data-hit href={hrefFor.read(hit.id)}>
      <ItemLine d={hit.doc} title={<Marked pieces={hit.title} />}
        about={<>{hit.author.length > 0 && <><Marked pieces={hit.author} /> · </>}{facts(hit.doc)}<Label pieces={hit.label} /></>} />
    </a>
  );
}

function InsideRows({ hit, view }: { hit: InsideHit; view: View }) {
  const more = hit.total - hit.places.length;
  return <>
    <h3 className="xp-of"><Thumb d={hit.doc} /><span dir="auto" lang={otherLang(hit.doc.lang)}>{hit.doc.title || "Untitled"}</span></h3>
    <Passages hit={hit} />
    {more > 0 && <a className="xp-more" data-hit href={linkTo({ q: view.q, kind: "inside", scope: { item: hit.id } })}>{more} more in this {noun(hit.doc.kind)}</a>}
  </>;
}
const sectionOf = (p: PlaceHit | undefined) => p?.section.map((x) => x.text).join("") ?? "";
const HOW: Record<PlaceHit["rank"], string> = { 3: "Just as you typed it", 2: "The words close together", 1: "Some of the words" };
/** The passages of an item, each section named once. As an index the sections are headings with their passages under them. */
function Passages({ hit: { id, places, doc: { lang } }, index = false }: { hit: InsideHit; index?: boolean }) {
  const mixed = index && places.some((p) => p.rank !== places[0].rank), Section = mixed ? "h4" : "h3";
  return (
    <ul className={index ? "xp-index" : "xp-places"}>
      {places.map((p, i) => {
        const other = places[i - 1]?.rank !== p.rank, named = sectionOf(p) && (other || sectionOf(places[i - 1]) !== sectionOf(p));
        return (
          <li key={p.at}>
            {mixed && other && <h3 className="xp-rank">{HOW[p.rank]}</h3>}
            {named && index && <Section className="xp-section" dir="auto"><Marked pieces={p.section} /></Section>}
            <a className="xp-passage" data-hit href={hrefFor.passage(id, { offset: p.at, snippet: p.words })}>
              {named && !index && <small dir="auto"><Marked pieces={p.section} /></small>}
              <span className="xp-text" dir="auto" lang={otherLang(lang)}><Marked pieces={p.text} /></span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function HighlightRow({ hit }: { hit: HighlightHit }) {
  const { meanings } = useSettings();
  return (
    <a className="xp-passage is-hl" data-hit href={hrefFor.highlight(hit.docId, hit.id)} style={{ "--c": `var(--sw-${hit.color})` } as CSSProperties}>
      <small><span className="xp-meaning">{labelOf(hit.color, meanings)}</span> · <span dir="auto" lang={otherLang(hit.lang)}>{hit.title}</span><Label pieces={hit.label} /></small>
      <span className="xp-text" dir="auto" lang={otherLang(hit.lang)}><Marked pieces={hit.text} /></span>
      {hit.note.length > 0 && <span className="xp-note"><Icon name="note" /><span dir="auto"><Marked pieces={hit.note} /></span></span>}
    </a>
  );
}
function NoteRow({ hit }: { hit: NoteHit }) {
  return (
    <a className="xp-row" data-hit href={hrefFor.notes(hit.id)}>
      <span className="xp-icon"><Icon name="note" /></span>
      <span className="xp-body">
        <b dir="auto" lang={otherLang(hit.title.length ? hit.lang : undefined)}>{hit.title.length ? <Marked pieces={hit.title} /> : "Untitled note"}</b>
        {hit.text.length > 0 && <span className="xp-text" dir="auto" lang={otherLang(hit.lang)}><Marked pieces={hit.text} /></span>}
        {(hit.about || hit.label.length > 0) && <small>{hit.about && <>Notepad of <span dir="auto" lang={otherLang(hit.aboutLang)}>{hit.about}</span></>}<Label pieces={hit.label} /></small>}
      </span>
    </a>
  );
}
/** Where a flashcard or an action leads: the highlight it was made from, else its item, else where they are kept. */
function madeFrom({ type, docId, highlightId }: CardHit): string {
  if (docId) return highlightId ? hrefFor.highlight(docId, highlightId) : hrefFor.read(docId);
  return type === "card" ? hrefFor.practice({ view: "all" }) : hrefFor.home();
}
function CardRow({ hit }: { hit: CardHit }) {
  return (
    <a className="xp-row" data-hit href={madeFrom(hit)}>
      <span className="xp-icon"><Icon name={hit.type === "card" ? "cards" : "task"} /></span>
      <span className="xp-body">
        <b dir="auto" lang={otherLang(hit.lang)}><Marked pieces={hit.front} /></b>
        {hit.back.length > 0 && <span className="xp-text" dir="auto" lang={otherLang(hit.lang)}><Marked pieces={hit.back} /></span>}
        <small>{hit.type === "card" ? "Flashcard" : hit.done ? "Action, done" : "Action"}{hit.about && <> · <span dir="auto" lang={otherLang(hit.aboutLang)}>{hit.about}</span></>}</small>
      </span>
    </a>
  );
}
