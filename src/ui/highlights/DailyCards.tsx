// The day's passages, one at a time. A passage that lends itself to it first has a gap to fill in your head; then
// it is kept coming, shown less often, or made into a flashcard.
import { passageWords } from "../../lib/highlightWords";
import { useEffect, useMemo, useRef, useState } from "react";
import { markShown, showLess, todaysPick, type Today } from "../../lib/daily";
import { fillGap } from "../../lib/recall";
import type { Meanings } from "../../lib/meanings";
import { meaningOf } from "../../lib/meanings";
import type { Highlight } from "../../lib/types";
import { gapFor, plainPassage } from "../../reader/after/make";
import { docTitles, getSettings, listCards } from "../deps";
import { messageFor } from "../errors";
import { Dialog } from "../Folders";
import { otherLang } from "../common";
import { Icon } from "../icons";
import { cardColor } from "../quoteCard";
import { hrefFor } from "../router";
import { toast } from "../toast";
import { makeOne } from "./changes";
import { thingsMarked } from "./daily-words";
import { kindOf } from "./model";
import "./highlights.css";

/** The passage in three pieces around the words to think of, or null when nothing in it is worth asking. */
export function gapOf(h: Highlight, lang?: string): [string, string, string] | null {
  const text = passageWords(h).replace(/\s+/g, " ").trim(), gap = gapFor(plainPassage(text, h.section, lang));
  if (!gap) return null;
  const asked = fillGap(gap.front), m = /\{\{(.+?)\}\}/.exec(gap.front), at = text.indexOf(asked);
  if (!m || at < 0) return null;
  const start = at + m.index, end = start + m[1].length;
  return [text.slice(0, start), m[1], text.slice(end)];
}

interface State extends Today { titles: Map<string, string>; langs: Map<string, string | undefined>; meanings: Meanings; cards: Set<string> }

export default function DailyCards({ onClose }: { onClose(): void }) {
  const [state, setState] = useState<State | null>(null), [at, setAt] = useState(0), [filled, setFilled] = useState(false), [busy, setBusy] = useState(false);
  const next = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([todaysPick(), docTitles(), getSettings(), listCards()]).then(([today, docs, settings, cards]) => {
      if (!live) return;
      // Where you left off.
      const first = today.list.findIndex((h) => !today.seen.has(h.id));
      setAt(first < 0 ? 0 : first);
      setState({ ...today, titles: new Map(docs.map((d) => [d.id, d.title])), langs: new Map(docs.map((d) => [d.id, d.lang])), meanings: settings.meanings, cards: new Set(cards.map((c) => c.highlightId)) });
    }, (e) => { toast(`They couldn’t be read. ${messageFor(e)}`, true); onClose(); });
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const h = state?.list[at];
  useEffect(() => {
    if (!state || !h) return;
    setFilled(false);
    void markShown(state.day, state.list.map((x) => x.id), h.id).catch(() => {});
  }, [h?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const word = !!h && meaningOf(h.color, state!.meanings) === "word";
  const gap = useMemo(() => (h && !word ? gapOf(h) : null), [h, word]);
  // The next passage takes the focus to its main button.
  useEffect(() => { next.current?.focus({ preventScroll: true }); }, [at, state]);

  if (!state) return null;
  const go = () => setAt(at + 1);
  const answer = (less: boolean) => { void showLess(h!.id, less).catch(() => {}); go(); };
  const card = async () => {
    setBusy(true);
    try {
      const made = await makeOne(h!, "card", state.meanings);
      setState({ ...state, cards: new Set(state.cards).add(h!.id) });
      toast(made.had ? "It has a flashcard already" : "Flashcard made. You’ll be asked tomorrow.");
    } catch (e) { toast(`The flashcard couldn’t be made. ${messageFor(e)}`, true); }
    finally { setBusy(false); }
  };

  if (!h) {
    return (
      <Dialog title={thingsMarked(state.list.length)} onClose={onClose} foot={<button ref={next} type="button" className="btn primary" onClick={onClose}>Done</button>}>
        <p>{state.list.length ? "That’s all for today." : "Nothing to show today. Mark passages while you read and they come back here."}</p>
        <p><a href={`${hrefFor.notes()}?view=highlights`} onClick={onClose}>All your highlights</a></p>
      </Dialog>
    );
  }
  const kind = kindOf(h.color, state.meanings), title = state.titles.get(h.docId) || "An item";
  return (
    <Dialog title={thingsMarked(state.list.length)} onClose={onClose} foot={
      <div className="daily-foot">
        <button ref={next} type="button" className="btn primary" onClick={() => answer(false)}>Keep showing</button>
        <button type="button" className="btn" onClick={() => answer(true)}>Less often</button>
        <button type="button" className="btn" disabled={busy || state.cards.has(h.id)} onClick={() => void card()}>
          <Icon name={state.cards.has(h.id) ? "check" : "cards"} />{state.cards.has(h.id) ? "Has a flashcard" : "Make a flashcard"}
        </button>
      </div>
    }>
      <p className="daily-count">
        <span role="status">{at + 1} of {state.list.length}</span>
        <button type="button" className="btn ghost sm hl-x" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
      </p>
      <figure className="daily-card" style={{ borderColor: cardColor(h.color) }}>
        <blockquote dir="auto" lang={otherLang(state.langs.get(h.docId))}>
          {gap ? <>{gap[0]}{filled ? <mark>{gap[1]}</mark> : <span className="daily-gap"><span className="sr">a missing part</span></span>}{gap[2]}</> : passageWords(h)}
        </blockquote>
        {h.note.trim() && (!gap || filled) ? <p className="hl-note" dir="auto"><Icon name="note" /><span className="sr">Note: </span>{h.note}</p> : null}
      </figure>
      {gap && !filled && <p><button type="button" className="btn wide" onClick={() => setFilled(true)}>Show the missing words</button></p>}
      <p className="daily-src">
        <span className="hl-what"><i style={{ background: cardColor(h.color) }} aria-hidden="true" />{kind.label}</span>
        <a href={hrefFor.highlight(h.docId, h.id)} onClick={onClose}>{title} ↗</a>
      </p>
    </Dialog>
  );
}
