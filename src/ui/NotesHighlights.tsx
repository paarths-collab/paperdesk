// The Highlights view in Notes: everything marked, in every item, found by what it is (to clear up, ideas, words…),
// where it is from, its tags or its date, and leading to something to do with it: open it, have it explained, make a
// card or an action, share it, or make a note from several, optionally with an AI first draft.
import { passageWords } from "../lib/highlightWords";
import { lazy, Suspense, useCallback, useDeferredValue, useMemo, useRef, useState } from "react";
import type { Highlight } from "../lib/types";
import type { Scope } from "../lib/export/base";
import { docToText, quotesInDoc, titleFromText } from "../lib/notesMarkdown";
import { allHighlights, docPlaces, getSettings, listCards, listFolders, newNote, removeCard, removeTask, saveNote, useLive } from "./notesDeps";
import { colorFor, DEFAULT_MEANINGS, plainColor } from "../lib/meanings";
import { DEFAULT_COLORS } from "../lib/palette";
import { fold } from "../lib/search";
import { ShowMore } from "./common";
import { quoteAttrs } from "./quoteCard";
import { useAiOn } from "./NotesAiUi";
import { useShelf } from "./practice/shelf";
import { hrefFor, navigate } from "./router";
import { toast } from "./toast";
import { Icon } from "./icons";
import { downloadBlob, stamp } from "./download";
import { messageFor } from "./errors";
import { cardsFrom, changeMeaning, editHighlights, makeOne, removeHighlights, type Told } from "./highlights/changes";
import { useCounting } from "./highlights/counting";
import { DailyLine } from "./highlights/DailyHome";
import { EditDialog, KindDialog, TagDialog } from "./highlights/Dialogs";
import { toCsv, toMarkdown } from "./highlights/export";
import { FilterBar } from "./highlights/Filters";
import { Menu } from "./highlights/Menu";
import { addressOf, filterHighlights, filtersFrom, grouped, kindOf, kindsIn, rowsOf, NO_FILTERS, type Filters, type HlRow, type Kind } from "./highlights/model";
import { Row, type Act } from "./highlights/Row";
import { countTags, withTags } from "./highlights/tags";
import { TagsDialog } from "./highlights/Tags";
import { Undo, useSaid } from "./highlights/Undo";
import "./highlights/highlights.css";

export { filterHighlights, type HlRow };
const PictureDialog = lazy(() => import("./highlights/PictureDialog"));

/** This many at a time: the list grows as someone scrolls. */
const PAGE = 100;
const byName = new Intl.Collator().compare;
const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : more}`;

/** A note document made of quote cards: grouped by article (in the order given), reading order within each. */
export function noteFromHighlights(rows: HlRow[]): { doc: unknown; text: string; title: string; quotes: string[] } {
  const groups: { docId: string; title: string; hs: Highlight[] }[] = [];
  for (const r of rows) {
    let g = groups.find((x) => x.docId === r.h.docId);
    if (!g) groups.push((g = { docId: r.h.docId, title: r.title, hs: [] }));
    g.hs.push(r.h);
  }
  const heading = (level: number, text: string) => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
  const content: unknown[] = [heading(1, groups.length === 1 ? `Notes on ${groups[0].title || "an article"}` : `Highlights from ${groups.length} articles`)];
  for (const g of groups) {
    if (groups.length > 1) content.push(heading(2, g.title || "An article"));
    for (const h of [...g.hs].sort((a, b) => a.start - b.start)) content.push({ type: "quoteCard", attrs: quoteAttrs(h, { title: g.title, docId: g.docId }) });
  }
  content.push({ type: "paragraph" });
  const doc = { type: "doc", content };
  const text = docToText(doc);
  return { doc, text, title: titleFromText(text), quotes: quotesInDoc(doc) };
}

/** Nothing marked yet: how to mark, and where to try it (the same button as an empty Practice). */
function NoHighlights() {
  const shelf = useShelf(), item = shelf && (shelf.goOn ?? shelf.recent[0]);
  return (
    <div className="empty">
      <b>No highlights yet</b>
      <p>Select a few words while you read and choose a colour. What you mark is gathered here.</p>
      {shelf && <a className="btn primary" href={item ? hrefFor.read(item.id) : hrefFor.add()}>{item ? "Try it now" : "Add something to read"}</a>}
    </div>
  );
}

const TakeSheet = lazy(() => import("./export/Sheet"));

type Open = { edit: HlRow } | { kind: HlRow[] } | { tag: HlRow[] } | { picture: HlRow } | { tags: true } | null;
const NONE: ReadonlySet<string> = new Set();

export function HighlightsView({ params }: { params: URLSearchParams }) {
  // Deferred, so that thousands of rows are drawn in slices and a tap is still answered meanwhile.
  // Those of an item in Trash are out of the list until it comes back.
  const hs = useDeferredValue(useLive(() => Promise.all([allHighlights(), docPlaces()]).then(([all, places]) => {
    const gone = new Set(places.filter((d) => d.deleted).map((d) => d.id));
    return all.filter((h) => !gone.has(h.docId));
  }), [], undefined as Highlight[] | undefined));
  const items = useLive(async () => (await docPlaces()).filter((d) => !d.deleted), [], undefined as Awaited<ReturnType<typeof docPlaces>> | undefined);
  const settings = useLive(() => getSettings(), [], undefined as Awaited<ReturnType<typeof getSettings>> | undefined);
  const folders = useLive(() => listFolders(), [], []);
  // A chip shows it is pressed at once; a long list follows without blocking the next tap.
  const chosenAddress = params.toString(), address = useDeferredValue(chosenAddress);
  const now = useMemo(() => filtersFrom(new URLSearchParams(chosenAddress)), [chosenAddress]);
  const f = useMemo(() => filtersFrom(new URLSearchParams(address)), [address]);
  const withCard = useLive(async () => (f.nocard ? new Set((await listCards()).map((c) => c.highlightId)) : NONE), [f.nocard, hs], NONE);
  const aiOn = useAiOn();
  const [picked, setPicked] = useState<Set<string>>(new Set()), [draft, setDraft] = useState(false), [busy, setBusy] = useState(false);
  const [take, setTake] = useState<Scope | null>(null);
  const [open, setOpen] = useState<Open>(null), { said, say, clear } = useSaid(), { line, run } = useCounting();
  const putBack = (undo: (told?: Told) => Promise<number | void> | void) => () => run("Putting back", async (told) => undo(told));
  const meanings = settings?.meanings ?? DEFAULT_MEANINGS, colors = settings?.colors ?? DEFAULT_COLORS;
  const set = useCallback((patch: Partial<Filters>) => navigate(addressOf({ ...filtersFrom(new URLSearchParams(location.hash.split("?")[1])), ...patch }), { replace: true }), []);

  const rows = useMemo(() => rowsOf(hs ?? [], items ?? []), [hs, items]);
  const kinds = useMemo(() => kindsIn(rows, meanings), [rows, meanings]);
  const articles = useMemo(() => {
    const count = new Map<string, { id: string; title: string; n: number }>();
    for (const r of rows) {
      const a = count.get(r.h.docId);
      if (a) a.n++; else count.set(r.h.docId, { id: r.h.docId, title: r.title, n: 1 });
    }
    return [...count.values()].sort((a, b) => byName(a.title, b.title));
  }, [rows]);
  const tags = useMemo(() => countTags(hs ?? [], items ?? []).map((t) => t.name), [hs, items]);
  const inFolder = useMemo(() => { const used = new Set(rows.map((r) => r.folderId)); return folders.filter((x) => used.has(x.id)).sort((a, b) => byName(a.name, b.name)); }, [rows, folders]);
  const shown = useMemo(() => filterHighlights(rows, f, meanings, withCard), [rows, f, meanings, withCard]);
  // One item alone is read in order.
  const by = f.doc && f.by === "date" ? "item" : f.by;
  const entries = useMemo(() => grouped(shown, by), [shown, by]);
  const [grown, setGrown] = useState({ address, many: PAGE }), room = grown.address === address ? grown.many : PAGE;
  const drawn = useMemo(() => {
    let n = 0, i = 0;
    for (; i < entries.length && n < room; i++) if ("row" in entries[i]) n++;
    return { list: entries.slice(0, i), left: entries.reduce((left, e, k) => left + (k >= i && "row" in e ? 1 : 0), 0) };
  }, [entries, room]);
  const kindFor = useMemo(() => {
    const known = new Map<string, Kind>();
    return (color: string) => { let k = known.get(color); if (!k) known.set(color, (k = kindOf(color, meanings))); return k; };
  }, [meanings]);
  const chosen = useMemo(() => rows.filter((r) => picked.has(r.h.id)), [rows, picked]);
  const allShownPicked = shown.length > 0 && shown.every((r) => picked.has(r.h.id));
  const toggle = useCallback((id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);

  /** One change at a time, and a plain word when it can't be made. */
  const working = useRef(false);
  const doing = async (work: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try { await work(); } catch (e) { toast(`That didn’t work. ${messageFor(e)}`, true); }
    finally { working.current = false; setBusy(false); }
  };

  const copy = (text: string, done: string) => {
    const p = navigator.clipboard?.writeText(text);
    if (p) p.then(() => toast(done), () => toast("Copying isn’t allowed here. Use Download instead.", true));
    else toast("Copying isn’t allowed here. Use Download instead.", true);
  };
  const remove = (list: HlRow[]) => doing(async () => {
    const undo = await run("Removing", (told) => removeHighlights(list.map((r) => r.h), told));
    say({ text: list.length === 1 ? "Highlight removed" : `${many(list.length, "highlight")} removed`, undo: putBack(undo) });
    setPicked((p) => new Set([...p].filter((id) => !list.some((r) => r.h.id === id))));
  });
  const recolour = (list: HlRow[], color: string, done?: string) => doing(async () => {
    const { undo, cards, tasks } = await run("Changing", (told) => changeMeaning(list.map((r) => r.h), color, meanings, told));
    const what = `${done ?? (list.length === 1 ? `Now “${kindOf(color, meanings).label}”` : `${many(list.length, "highlight")} are now “${kindOf(color, meanings).label}”`)}`;
    const also = cards ? `. ${many(cards, "flashcard")} made` : tasks ? `. ${many(tasks, "action")} made` : "";
    say({ text: what + also, undo: putBack(undo) });
  });
  /** It has been understood: the mark stays, without the meaning, unless it is now worth keeping as important. */
  const gotIt = (row: HlRow) => {
    const plain = plainColor(meanings, colors), important = colorFor("important", meanings, colors), color = plain ?? important;
    if (!color) return;
    void doing(async () => {
      const { undo } = await changeMeaning([row.h], color, meanings);
      say({
        text: "Cleared up", undo: putBack(undo),
        more: plain && important ? { label: `Mark as ${kindOf(important, meanings).label}`, run: () => void recolour([{ ...row, h: { ...row.h, color } }], important) } : undefined,
      });
    });
  };

  const act = (what: Act, row: HlRow) => {
    const { h } = row;
    if (what === "copy") copy(`“${passageWords(h)}”${row.docGone ? "" : `\n— ${row.title}`}`, "Copied");
    if (what === "edit") setOpen({ edit: row });
    if (what === "kind") setOpen({ kind: [row] });
    if (what === "picture") setOpen({ picture: row });
    if (what === "remove") void remove([row]);
    if (what === "gotIt") gotIt(row);
    if (what === "card" || what === "action") void doing(async () => {
      const made = await makeOne(h, what, meanings);
      if (made.had) { say({ text: what === "card" ? "It has a flashcard already" : "It is in your actions already", more: what === "action" ? { label: "See actions", run: () => navigate(hrefFor.actions()) } : undefined }); return; }
      const card = made.card, task = made.task;
      say({
        text: card ? "Flashcard made. You’ll be asked tomorrow." : "Added to your actions",
        undo: async () => { if (card) await removeCard(card.id); if (task) await removeTask(task.id); },
        more: task ? { label: "See actions", run: () => navigate(hrefFor.actions()) } : { label: "See flashcards", run: () => navigate(hrefFor.practice({ view: "all", doc: h.docId })) },
      });
    });
  };
  const latest = useRef(act);
  latest.current = act;
  const onAct = useCallback((what: Act, row: HlRow) => latest.current(what, row), []);

  const tagChosen = (typed: string) => doing(async () => {
    const undo = await run("Tagging", (told) => editHighlights(chosen.map((r) => r.h), (h) => ({ tags: withTags(h.tags, typed) }), told));
    say({ text: `${many(chosen.length, "highlight")} tagged “${withTags([], typed).join("”, “")}”`, undo: putBack(undo) });
  });
  const flashcards = () => doing(async () => {
    const { made, undo } = await run("Making flashcards", (told) => cardsFrom(chosen.map((r) => r.h), meanings, told));
    say(made ? { text: `${many(made, "flashcard")} made. You’ll be asked tomorrow.`, undo: putBack(undo) } : { text: "Each of these has a flashcard already" });
  });

  async function make() {
    if (!chosen.length || working.current) return;
    working.current = true;
    setBusy(true);
    try {
      // Keep the order the articles appear in the list.
      const order = new Map(shown.map((r, i) => [r.h.docId, i]));
      const rowsInOrder = [...chosen].sort((a, b) => (order.get(a.h.docId) ?? 1e9) - (order.get(b.h.docId) ?? 1e9));
      const made = noteFromHighlights(rowsInOrder);
      const n = newNote();
      const saved = await saveNote({ id: n.id, title: made.title, doc: made.doc, text: made.text, quotes: made.quotes } as Parameters<typeof saveNote>[0]);
      if (!saved) throw new Error("not saved");
      setPicked(new Set());
      navigate(hrefFor.notes(n.id) + (draft && aiOn ? "?draft=1" : ""));
    } catch {
      toast("The note couldn’t be made. Try again.", true);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  const file = (text: string, type: string, ext: string) => downloadBlob(new Blob([text], { type: `${type};charset=utf-8` }), `highlights-${stamp()}.${ext}`);

  if (hs === undefined || items === undefined) return <div className="hl-view" aria-busy="true" />;
  return (
    <div className="hl-view">
      {take && <Suspense fallback={null}><TakeSheet scope={take} onClose={() => setTake(null)} /></Suspense>}
      {rows.length === 0 ? (
        <NoHighlights />
      ) : (
        <>
          <DailyLine rev={hs} />
          <FilterBar f={now} set={set} choices={{ kinds, items: articles, folders: inFolder, tags }} onTags={() => setOpen({ tags: true })} />
          <div className="hl-count">
            <span role="status">{shown.length === rows.length ? many(rows.length, "highlight") : `${shown.length.toLocaleString("en-GB")} of ${rows.length.toLocaleString("en-GB")}`}</span>
            {shown.length ? (
              <>
                <button type="button" className="btn ghost sm" onClick={() => setPicked((p) => { const n = new Set(p); shown.forEach((r) => (allShownPicked ? n.delete(r.h.id) : n.add(r.h.id))); return n; })}>
                  {allShownPicked ? "Unselect these" : "Select all shown"}
                </button>
                <Menu label="Export what is shown" items={[
                  { label: "Copy as Markdown", icon: <Icon name="copy" />, run: () => copy(toMarkdown(shown, meanings), `${many(shown.length, "highlight")} copied`) },
                  { label: "Download as Markdown", icon: <Icon name="download" />, run: () => file(toMarkdown(shown, meanings), "text/markdown", "md") },
                  { label: "Download as a table (CSV)", icon: <Icon name="table" />, run: () => file(toCsv(shown, meanings), "text/csv", "csv") },
                  { label: "Obsidian, Notion and more…", icon: <Icon name="share" />, run: () => setTake(shown.length === rows.length ? {} : { highlightIds: shown.map((r) => r.h.id) }) },
                ]}><Icon name="download" /><span className="hl-export-word">Export</span></Menu>
              </>
            ) : null}
          </div>
          {shown.length === 0 ? (
            <div className="empty">
              <b>Nothing matches</b>
              <p><button className="btn" type="button" onClick={() => set(NO_FILTERS)}>Clear the filters</button></p>
            </div>
          ) : (
            <ul className="hl-rows">
              {drawn.list.map((e) => ("head" in e
                ? <li key={e.key} className="hl-head"><h2 dir="auto">{e.head}</h2></li>
                : <Row key={e.key} row={e.row} kind={kindFor(e.row.h.color)} picked={picked.has(e.row.h.id)} grouped={by === "item"} onPick={toggle} onAct={onAct} />))}
            </ul>
          )}
          {drawn.left > 0 && <ShowMore left={drawn.left} onMore={(everything) => setGrown({ address, many: everything ? shown.length : room + PAGE })} />}
          <p><a className="btn ghost" href={hrefFor.map()}><Icon name="map" />Your ideas as a map</a></p>
        </>
      )}
      {said || chosen.length || line ? (
        <div className="hl-foot">
          {said && <Undo key={said.n} said={said} clear={clear} />}
          {line && !chosen.length ? <div className="hl-bar"><span className="hl-bar-n" role="status">{line}</span></div> : null}
          {chosen.length ? (
            <div className="hl-bar" role="region" aria-label="Selected highlights">
              <span className="hl-bar-n" role={line ? "status" : undefined}>{line || `${chosen.length} selected`}</span>
              {aiOn ? (
                <label className="hl-draft"><input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} />AI first draft</label>
              ) : null}
              <button className="btn primary sm" type="button" disabled={busy} onClick={make}><Icon name="note" />Make a note from these</button>
              <Menu label="More for the selected highlights" items={[
                { label: "Add a tag", icon: <Icon name="tag" />, run: () => setOpen({ tag: chosen }) },
                { label: "Make flashcards", icon: <Icon name="cards" />, run: () => void flashcards() },
                { label: "Copy as Markdown", icon: <Icon name="copy" />, run: () => copy(toMarkdown(chosen, meanings), `${many(chosen.length, "highlight")} copied`) },
                { label: "Change what they are", icon: <Icon name="marker" />, run: () => setOpen({ kind: chosen }) },
                { label: "Remove", icon: <Icon name="trash" />, danger: true, run: () => void remove(chosen) },
              ]}><Icon name="more" /></Menu>
              <button className="btn ghost sm hl-x" type="button" aria-label="Clear the selection" onClick={() => setPicked(new Set())}><Icon name="x" /></button>
            </div>
          ) : null}
        </div>
      ) : null}
      {open && "edit" in open && <EditDialog h={open.edit.h} all={tags} onClose={() => setOpen(null)} onSave={(patch) => void doing(async () => {
        const undo = await editHighlights([open.edit.h], () => patch);
        say({ text: "Saved", undo });
      })} />}
      {open && "kind" in open && <KindDialog colors={[...colors, ...(open.kind.length === 1 ? [open.kind[0].h.color] : [])]} meanings={meanings} now={open.kind.length === 1 ? open.kind[0].h.color : undefined} onClose={() => setOpen(null)} onPick={(c) => void recolour(open.kind, c)} />}
      {open && "tag" in open && <TagDialog n={open.tag.length} all={tags} onClose={() => setOpen(null)} onSave={(t) => void tagChosen(t)} />}
      {open && "picture" in open && <Suspense fallback={null}><PictureDialog row={open.picture} onClose={() => setOpen(null)} /></Suspense>}
      {open && "tags" in open && <TagsDialog onClose={() => setOpen(null)} say={(s) => say(s.undo ? { ...s, undo: putBack(s.undo) } : s)} onRenamed={(from, to) => { if (fold(f.tag) === fold(from)) set({ tag: to }); }} />}
    </div>
  );
}
