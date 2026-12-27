// The Highlights tab: everything marked in this item, in reading order. A calm list first. What helps to find
// something (what the colours stand for, tags), to go through them, and the few things to do with all of them stand
// above it. "Important" shows them section by section: a summary in the person's own choice.
import { useMemo, useState } from "react";
import { labelOf, meaningInfo, meaningOf } from "../lib/meanings";
import { listCards, listTasks } from "../lib/study";
import type { Highlight } from "../lib/types";
import { useLive } from "../lib/useLive";
import { knownMeaning } from "./after/define";
import { focusList, useDoings, useStepAside, type Ways } from "./after/doings";
import { Filters } from "./after/Filters";
import { hideMarks, useMarksHidden } from "./after/hide";
import { Item, Items, swatch } from "./after/Item";
import { cameOf, hasTag, isKind, kindsOf, tagsOf, withoutCard, type Came } from "./after/list";
import { makeCards, undoMade } from "./after/made";
import { passageOf } from "./after/make";
import { Summaries } from "./after/Summaries";
import type { ArticleMeta } from "./kit";
import { lookingAt } from "./passage";
import { useReader } from "./reader";
import { Icon } from "./shared";
import { Also } from "../ui/map/Also";
import "./after/tab.css";

interface Props extends Ways {
  /** The ones that are quoted in a note. */
  quoted: Set<string>;
  meta: ArticleMeta;
}
const NOTHING: Came = { cards: [], tasks: [] };
/** Where each colour gets its name and what it does. */
const COLOURS = "#/settings?section=colours";

export function HighlightsTab({ quoted, meta, ...ways }: Props) {
  const r = useReader(), { api, doc, list, settings, toast } = r, { meanings } = settings;
  const [kindKey, setKind] = useState(""), [tag, setTag] = useState(""), [more, setMore] = useState(false);
  const on = useDoings(ways), aside = useStepAside(ways.onJump), hidden = useMarksHidden();

  const made = useLive(async () => ({ cards: await listCards().catch(() => []), tasks: await listTasks(doc.id).catch(() => []) }), [doc.id], NOTHING), came = useMemo(() => cameOf(made), [made]);
  const kinds = useMemo(() => kindsOf(list, settings), [list, settings]), tags = useMemo(() => tagsOf(list), [list]), tagNames = useMemo(() => tags.map((t) => t.name), [tags]);
  // A choice that nothing is left of falls back to everything.
  const kind = kinds.find((k) => k.key === kindKey), only = tagNames.find((t) => t === tag);
  const shown = useMemo(() => list.filter((h) => (!kind || isKind(h, kind, meanings)) && (!only || hasTag(h, only))), [list, kind, only, meanings]);
  /** Where each one is in the text now; null when its words can't be found. */
  const places = useMemo(() => new Map(api?.highlights.map((h) => [h.id, h._pos])), [api, list]); // eslint-disable-line react-hooks/exhaustive-deps
  const lost = shown.filter((h) => places.get(h.id) === null), found = lost.length ? shown.filter((h) => !lost.includes(h)) : shown;
  const cardless = useMemo(() => (api ? withoutCard(shown, made.cards, meanings) : []), [api, shown, made.cards, meanings]);
  if (!list.length) return <><Nothing /><Also docId={doc.id} /></>;

  /** On from the place being read. Clearing up starts at the first one, so that none is left over at the end. */
  const goThrough = (clear?: boolean) => {
    const here = lookingAt(r), at = clear ? 0 : found.findIndex((h) => (places.get(h.id)?.[1] ?? 0) > here);
    aside();
    r.emit("walk", { ids: found.map((h) => h.id), at: Math.max(0, at), clear });
  };
  const copy = () => {
    const text = api && navigator.clipboard?.writeText(api.markdown(meta, shown));
    if (text) text.then(() => toast("Notes copied as Markdown"), () => toast("Copy blocked by the browser"));
    else toast("Copy blocked by the browser");
  };

  const draw = (h: Highlight, how?: "bare" | "lost") => (
    <Item key={h.id} h={h} label={labelOf(h.color, meanings)} bare={how === "bare"} lost={how === "lost"} section={(api?.sections().length ?? 0) > 1 ? h.section : undefined}
      inNotes={quoted.has(h.id)} came={came.get(h.id) ?? NOTHING} tags={tagNames} on={on} />
  );
  const makesCards = kind?.does === "new" || kind?.does === "word", makeThem = cardless.length > 0 && <MakeCards from={cardless} />;
  return (
    <div className="hl">
      <Filters all={list.length} kinds={kinds} kind={kind} onKind={setKind} tags={tags} tag={only} onTag={setTag} />
      <div className="hl-bar">
        {kind?.does === "confusing" && found.length > 0 ? <button type="button" className="kit-btn" onClick={() => goThrough(true)}><Icon name="help" />Clear these up</button>
          : found.length > 1 && <button type="button" className="kit-btn" onClick={() => goThrough()}><Icon name="target" />Go through them</button>}
        {makesCards && makeThem}
        {kind?.does === "action" && r.can("actions") && <button type="button" className="kit-btn" onClick={() => { aside(); r.run("actions", { text: "highlights" }); }}><Icon name="task" />What can I do with this?</button>}
        <button type="button" className="kit-btn hl-end" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Less" : "More"}<Icon name={more ? "up" : "down"} /></button>
      </div>
      {more && (
        <div className="hl-more">
          <button type="button" className="hl-switch" role="switch" aria-checked={hidden} onClick={() => hideMarks(!hidden)}>
            <span><b>Hide on the page</b><small>For a clean text to read. They stay in this list.</small></span><i aria-hidden="true" />
          </button>
          <button type="button" className="kit-btn" onClick={copy}><Icon name="copy" />Copy {shown.length < list.length ? "these " : ""}as Markdown</button>
          {!makesCards && makeThem}
          <a className="kit-btn" href={COLOURS}><Icon name="settings" />Change what the colours do</a>
        </div>
      )}
      {hidden && !more && <p className="hl-off">Hidden on the page. <button type="button" className="kit-btn" onClick={() => hideMarks(false)}>Show them</button></p>}
      {!shown.length && <p className="rp-empty">None of these has that tag.</p>}
      {kind?.does === "important" && api && found.length > 0
        ? <Summaries key={only} api={api} list={found} at={(h) => places.get(h.id)?.[0] ?? h.start} draw={(h) => draw(h, "bare")} />
        : <Items key={`${kind?.key}${only}`} list={found} draw={(h) => draw(h)} />}
      {lost.length > 0 && (
        <section className="hl-lost" aria-labelledby="hl-lost">
          <h3 id="hl-lost">Couldn’t find these on the page</h3>
          <p className="rp-hint">The text has changed since you marked them. The words you marked are kept here.</p>
          {lost.map((h) => draw(h, "lost"))}
        </section>
      )}
      <Also docId={doc.id} />
    </div>
  );
}

/** For highlights from before the colours did anything: their flashcards, all at once, and gone again with Undo. */
function MakeCards({ from }: { from: Highlight[] }) {
  const { api, doc, settings, toast } = useReader(), [busy, setBusy] = useState(false);
  const many = (n: number) => (n === 1 ? "1 flashcard" : `${n} flashcards`);
  const makeAll = async () => {
    setBusy(true);
    try {
      const done = await makeCards(from, (h) => ({ does: meaningOf(h.color, settings.meanings)!, p: passageOf(api!, h) }), doc.title, (p) => knownMeaning(doc.id, p));
      const undo = { label: "Undo", run: () => { void Promise.all(done.map(undoMade)).then(() => toast(`${many(done.length)} removed`), () => {}); } };
      toast(done.length ? `${many(done.length)} made` : "Those words are in your flashcards already", false, done.length ? undo : undefined);
      focusList();
    } catch (e) { toast(`Not all flashcards could be made. ${(e as Error).message}`, true); }
    setBusy(false);
  };
  return <button type="button" className="kit-btn" disabled={busy} onClick={makeAll}><Icon name="cards" />{from.length === 1 ? "Make a flashcard" : `Make ${from.length} flashcards`} from {from.length === 1 ? "this" : "these"}</button>;
}

/** Before the first highlight: how to make one, and what each colour leads to. */
function Nothing() {
  const { settings: { colors, meanings } } = useReader();
  return (
    <>
      <p className="rp-label">Highlights</p>
      <p className="rp-empty">Highlights and notes you make show up here, in reading order. Select text and pick a colour, or press H.</p>
      <dl className="hl-legend">
        {colors.map((c) => {
          const does = meaningOf(c, meanings);
          return <div key={c}><dt><i style={swatch(c)} aria-hidden="true" />{labelOf(c, meanings)}</dt><dd>{does ? meaningInfo(does).next : "Only a colour"}</dd></div>;
        })}
      </dl>
      <a className="hl-link" href={COLOURS}>Change what the colours do</a>
    </>
  );
}
