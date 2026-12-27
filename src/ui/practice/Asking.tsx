// One card at a time: the question, a try, the answer, and how well it was known. Every answer is saved at once, so
// leaving in the middle loses nothing. The rules are in sitting.ts and the card itself is CardFace.
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { daysLater, nextLabel } from "../../lib/recall";
import type { Card, Grade, Settings } from "../../lib/types";
import { gradeCard, removeCard, updateCard } from "../deps";
import { messageFor } from "../errors";
import { focusMenu, menuKeyDown } from "../focusTrap";
import { Icon } from "../icons";
import { toast } from "../toast";
import { CardFace, GradeButtons } from "./CardFace";
import { EditCard } from "./EditCard";
import { ANSWERS, oneWayOn, optionsOf, quizOf, suggested, verdictOf } from "./grade";
import { linkOf, placeOf, takeBack } from "./shelf";
import { answered, cardNow, changed, putOff, takenOut, tally, vanished, type Sitting } from "./sitting";
import { aloudOn, canSpeak, langFor, setAloud, spoken, useVoice } from "./speak";

/** Time spent on a card: only while the page is in sight, and at most a minute and a half (someone may have walked away). */
function useSpent(turn: string) {
  const since = useRef(0), sum = useRef(0);
  useEffect(() => {
    sum.current = 0; since.current = document.hidden ? 0 : Date.now();
    const on = () => {
      if (since.current) sum.current += Date.now() - since.current;
      since.current = document.hidden ? 0 : Date.now();
    };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [turn]);
  return () => Math.min(90_000, sum.current + (since.current ? Date.now() - since.current : 0));
}

/** Where "Show the answer" was, the answers to pick from appear: the second tap of a double tap is not one of them. */
const DOUBLE_TAP_MS = 300;

interface Props { sitting: Sitting; settings: Settings; onChange(s: Sitting): void; onStop(): void }
export function Asking({ sitting: s, settings, onChange, onStop }: Props) {
  const card = cardNow(s)!, item = s.items[card.docId], { at, of } = tally(s), plan = settings.recall.plan;
  const quiz = card.kind === "quiz" ? quizOf(card) : null, onceMore = s.twice.includes(card.id), last = s.steps.at(-1);
  const one = oneWayOn(card, plan, onceMore);
  const turn = `${card.id}:${s.steps.length}`, lang = langFor(card.front, item?.lang);
  const [editing, setEditing] = useState(false), [aloud, setOn] = useState(aloudOn);
  const box = useRef<HTMLElement>(null), working = useRef(false), shownAt = useRef(0), spent = useSpent(turn), voice = useVoice(settings.voice);

  /** One thing at a time: the card is locked until the next one stands there, so no answer counts twice. When it can't be saved the card stays. */
  async function work(what: string, fn: () => Promise<Sitting | undefined>) {
    if (working.current) return;
    working.current = true;
    let next: Sitting | undefined;
    try { next = await fn(); } catch (e) { toast(`Couldn’t ${what}. ${messageFor(e)}`, true); }
    if (next) onChange(next);
    if (!next || next.steps.length === s.steps.length) working.current = false;
  }
  useLayoutEffect(() => { working.current = false; }, [turn]);
  const show = (tried = s.tried) => onChange({ ...s, shown: true, tried });
  const grade = (g: Grade) => work("save your answer", async () => {
    const r = await gradeCard(card.id, g, Date.now(), plan);
    if (!r) toast("That flashcard was removed, so here is the next one.");
    return r ? answered(s, g, r, spent()) : vanished(s);
  });
  const remove = () => work("remove it", async () => { await removeCard(card.id); return takenOut(s); });
  const later = () => void work("put it off", async () => putOff(s));
  const undo = () => work("undo that", () => takeBack(s));
  const keep = (c: Card) => {
    setEditing(false);
    if (c.suspended) toast("Saved. This flashcard isn’t asked for now.");
    onChange(c.suspended ? vanished(changed(s, c)) : changed(s, c));
  };
  const tooSoon = () => Date.now() - shownAt.current < DOUBLE_TAP_MS;
  const hear = () => (voice.on ? voice.stop() : voice.start(spoken(card, s.shown), lang));

  // A new card starts at the top and is read out by a screen reader; so is the answer when it shows.
  useLayoutEffect(() => {
    const part = box.current?.querySelector<HTMLElement>(s.shown ? "[data-answer]" : "[data-ask]");
    shownAt.current = Date.now();
    if (!s.shown) document.documentElement.scrollTop = 0;
    part?.focus({ preventScroll: true });
    if (s.shown) part?.scrollIntoView?.({ block: "nearest" });
  }, [turn, s.shown]);
  useEffect(() => {
    voice.stop();
    if (aloud && !s.shown) voice.start(spoken(card, false), lang);
  }, [turn, s.shown]); // eslint-disable-line react-hooks/exhaustive-deps

  // Space and Enter press the button that someone went to with the keyboard, not the one that was pressed with the mouse before.
  const pointed = useRef(false), keys = useRef((_: KeyboardEvent) => {});
  keys.current = (e) => {
    const mouse = pointed.current;
    pointed.current = false;
    if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const el = e.target instanceof Element ? e.target : null, n = Number(e.key) - 1, key = e.key.toLowerCase();
    if (editing || el?.closest("input, textarea, select, [contenteditable], [role='dialog'], [role='menu']")) return;
    let act: (() => void) | undefined;
    if (key === " " || key === "enter") act = s.shown || (!mouse && el?.closest("button, a, summary")) ? undefined : () => show();
    else if (s.shown && ANSWERS[n]) act = () => { if (!quiz || !tooSoon()) void grade(one && n ? "good" : ANSWERS[n][0]); }; // the same keys pick an option
    else if (!s.shown && quiz && quiz.options[n]) act = () => show([optionsOf(card, quiz)[n]]);
    else act = { u: () => void undo(), e: () => setEditing(true), arrowright: later }[key];
    if (act) { e.preventDefault(); act(); }
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e), press = () => { pointed.current = true; };
    document.addEventListener("keydown", on); document.addEventListener("pointerdown", press, true);
    return () => { document.removeEventListener("keydown", on); document.removeEventListener("pointerdown", press, true); };
  }, []);

  const openPlace = async (e: MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; // a new tab gets the plain link
    e.preventDefault();
    location.hash = await placeOf(card);
  };
  const speaker = canSpeak(), listen = speaker && card.kind !== "word"; // a word has a button of its own
  const note = s.shown || !last ? "" : last.did === "remove" ? "Flashcard removed." : last.did === "skip" ? (last.before.due < daysLater(Date.now(), 1) ? "Put off until later today." : "Left for another day.") : "";
  return (
    <main className="wrap page practice pr-sit" ref={box}>
      <h1 className="sr">Practice</h1>
      <header className="pr-top">
        <button className="pr-icon pr-stop" type="button" onClick={onStop}><Icon name="x" /><span>Stop</span></button>
        <p className="pr-at">{onceMore ? "Once more" : `${at} of ${of}`}</p>
        {last ? <button className="pr-icon" type="button" aria-label="Undo" title="Undo (U)" onClick={undo}><Icon name="undo" /></button> : <span className="pr-icon" />}
        <More aloud={speaker ? aloud : undefined} onAloud={(on) => { setAloud(on); setOn(on); if (on) voice.start(spoken(card, s.shown), lang); else voice.stop(); }}
          onEdit={() => setEditing(true)} onLater={later} onRemove={remove} />
        <i className="pr-bar" aria-hidden="true"><i style={{ width: `${((onceMore ? of : at - 1) / Math.max(1, of)) * 100}%` }} /></i>
      </header>
      <div role="status">{note && <p className="pr-note"><span>{note}</span><button type="button" onClick={undo}>Undo</button></p>}</div>
      <div className="pr-card" key={turn}>
        {(item || listen) && <div className="pr-from">
          {item && <a href={linkOf(card)} onClick={openPlace} aria-label={`See it in “${item.title || "Untitled"}”`} title="See where it comes from"><Icon name="book" /><span>{item.title || "Untitled"}</span></a>}
          {listen && <button className="pr-icon" type="button" aria-label={voice.on ? "Stop reading aloud" : "Read it aloud"} title={voice.on ? "Stop" : "Read it aloud"} aria-pressed={voice.on} onClick={hear}><Icon name="headphones" /></button>}
        </div>}
        <CardFace card={card} shown={s.shown} tried={s.tried} lang={item?.lang} onTry={(tried) => onChange({ ...s, tried })} onShow={show} onHear={speaker ? hear : undefined}
          onAnswer={(back) => void work("save it", async () => changed(s, await updateCard(card.id, { back })))} />
      </div>
      <footer className="pr-foot">
        {s.shown ? <>
          <p className="muted" aria-hidden="true">How well did you know it?</p>
          <GradeButtons one={one} main={suggested(verdictOf(card, s.tried))} onGrade={(g) => { if (!tooSoon()) void grade(g); }} when={(g) => (g === "again" ? "today" : nextLabel(card, g, Date.now(), plan))} />
        </> : <button className={`btn pr-go${quiz ? "" : " primary"}`} type="button" aria-keyshortcuts="Space" onClick={() => show()}>Show the answer<kbd aria-hidden="true">Space</kbd></button>}
      </footer>
      {editing && <EditCard card={card} onSaved={keep} onClose={() => setEditing(false)} />}
    </main>
  );
}

/** What is needed now and then: hearing the questions, changing, putting off or removing the card. */
function More({ aloud, onAloud, onEdit, onLater, onRemove }: { aloud?: boolean; onAloud(on: boolean): void; onEdit(): void; onLater(): void; onRemove(): void }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLSpanElement>(null), button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", outside); document.addEventListener("focusin", outside); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("focusin", outside); document.removeEventListener("keydown", key); };
  }, [open]);
  const pick = (fn: () => void) => () => { button.current?.focus(); setOpen(false); fn(); };
  return (
    <span className="more" ref={box}>
      <button className="pr-icon" ref={button} type="button" aria-label="More for this flashcard" title="More" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="more" /></button>
      {open && (
        <div className="menu" role="menu" ref={focusMenu} onKeyDown={menuKeyDown}>
          <button type="button" role="menuitem" onClick={pick(onEdit)}><Icon name="pencil" />Change this flashcard<kbd aria-hidden="true">E</kbd></button>
          <button type="button" role="menuitem" onClick={pick(onLater)}><Icon name="clock" />Later today<kbd aria-hidden="true">→</kbd></button>
          {aloud !== undefined && <button type="button" role="menuitem" onClick={pick(() => onAloud(!aloud))}><Icon name="headphones" />{aloud ? "Stop reading questions aloud" : "Read the questions aloud"}</button>}
          <button className="danger" type="button" role="menuitem" onClick={pick(onRemove)}><Icon name="trash" />Remove this flashcard</button>
        </div>
      )}
    </span>
  );
}
