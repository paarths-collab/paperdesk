// Before a sitting: how much there is for today and one large button. Everything else waits behind "Options" and below.
import { TakeButton } from "../export/TakeButton";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { undoMade } from "../../reader/after/made";
import type { Card, Highlight, Settings } from "../../lib/types";
import { Icon } from "../icons";
import { hrefFor, navigate } from "../router";
import { Switch } from "../settings/parts";
import { toast } from "../toast";
import { EditCard } from "./EditCard";
import { FromHighlights } from "./FromHighlights";
import { HowItGoes } from "./HowItGoes";
import { useShelf, type Shelf } from "./shelf";
import { begin, choices, comingUp, fits, further, keptSitting, minutesFor, paramsOf, todays, type Sitting, type Which } from "./sitting";
import { aloudOn, canSpeak, setAloud } from "./speak";
import { cardsText, fromLine, howToMake, inDays, named, nextLine, onlyLine } from "./wording";

/** The time, looked at again every minute and when the person comes back: cards fall due while the page is open. */
function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const on = () => setNow(Date.now()), timer = setInterval(on, 60_000);
    document.addEventListener("visibilitychange", on);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", on); };
  }, []);
  return now;
}

interface Props { which: Which; settings: Settings; /** Coming back from a sitting: the focus goes to the top. */ back: boolean; onBegin(s: Sitting, again?: boolean): void }
export function Start({ which, settings, back, onBegin }: Props) {
  const shelf = useShelf(), now = useNow(), top = useRef<HTMLHeadingElement>(null), looked = useRef(false);
  const [writing, setWriting] = useState(false), [made, setMade] = useState<Highlight[]>([]);
  useEffect(() => { if (back) top.current?.focus(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Someone who left in the middle goes on where they were, before this page has been seen.
  useLayoutEffect(() => {
    if (!shelf || looked.current) return;
    looked.current = true;
    const left = keptSitting(shelf.cards, which, Date.now());
    if (left) onBegin(left, true);
  }, [shelf]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (cards: Card[]) => onBegin(begin(cards, which, Date.now(), shelf!.items));
  return (
    <main className="wrap page practice" aria-busy={!shelf}>
      <h1 ref={top} tabIndex={-1}>Practice</h1>
      {shelf && (shelf.cards.length ? <>
        <ForToday shelf={shelf} which={which} settings={settings} now={now} onGo={go} />
        <div className="pr-rows">
          <Options shelf={shelf} which={which} perDay={settings.recall.perDay} now={now} />
          <a className="pr-row" href={hrefFor.practice({ view: "all" })}><span>All flashcards</span><Icon name="chevron" /></a>
          <HowItGoes cards={shelf.cards} now={now} />
          <TakeButton scope={which.docId ? { docId: which.docId } : {}} to="anki" className="pr-row pr-take"><span>Take your flashcards with you</span><Icon name="chevron" /></TakeButton>
        </div>
      </> : <NoCards shelf={shelf} settings={settings} onWrite={() => setWriting(true)} onMade={(list) => { setMade(list); top.current?.focus(); }} />)}
      <div role="status">{made.length > 0 && <Made list={made} onDone={() => setMade([])} />}</div>
      {writing && <EditCard onClose={() => setWriting(false)} items={shelf?.recent} onSaved={() => { setWriting(false); toast("Saved. It comes tomorrow for the first time."); }} />}
    </main>
  );
}

/** What was just made from the highlights, with the way to take it all back. */
function Made({ list, onDone }: { list: Highlight[]; onDone(): void }) {
  const many = (n: number) => (n === 1 ? "1 flashcard" : `${n} flashcards`);
  // (One that was answered or changed meanwhile stays, so what went is counted.)
  const undo = () => Promise.all(list.map(undoMade)).then((gone) => { onDone(); toast(`${many(gone.filter((m) => m.card).length)} removed`); }, () => toast("Couldn’t take them back.", true));
  return (
    <div className="note-undo">
      <span>{many(list.length)} made</span>
      <button className="btn sm" type="button" onClick={() => void undo()}>Undo</button>
      <button className="btn ghost sm" type="button" aria-label="Dismiss" onClick={onDone}><Icon name="x" /></button>
    </div>
  );
}

function ForToday({ shelf, which, settings, now, onGo }: { shelf: Shelf; which: Which; settings: Settings; now: number; onGo(cards: Card[]): void }) {
  const { cards, items } = shelf, { perDay } = settings.recall, today = todays(cards, perDay, now, which), n = today.cards.length, chosen = !!(which.docId || which.only || which.ids);
  if (n) return (
    <section className="pr-now">
      <h2>{cardsText(n)} today</h2>
      <p>About {minutesFor(n)} {minutesFor(n) === 1 ? "minute" : "minutes"}.{today.waiting > 0 && " The rest can wait."}</p>
      <p className="muted">{chosen ? onlyLine(which, items) : fromLine(today.cards, items)}</p>
      <button className="btn primary pr-go" type="button" onClick={() => onGo(today.cards)}>Start</button>
    </section>
  );
  const ahead = further(cards, now, which), next = comingUp(cards.filter((c) => fits(c, which, now)), perDay, now);
  const [none, how] = which.only === "missed" ? ["Nothing missed lately", "Cards you didn’t know in the last week show up here."]
    : which.only === "words" ? ["No words yet", "Look up a word while you read and add it to your words. It then comes back until you know it."]
    : ["No flashcards from here yet", howToMake(settings.meanings, settings.colors)];
  const title = chosen ? (next ? "Nothing here for today" : none) : today.waiting ? "That’s enough for today" : today.done ? "Done for today" : "Nothing to do today";
  return (
    <section className="pr-now">
      <h2>{title}</h2>
      {today.waiting > 0 ? <p>{cardsText(today.done)} answered. The rest can wait until tomorrow.</p>
        : <p>{next ? nextLine(next) : chosen ? how : "None of your flashcards are asked for now."}</p>}
      {chosen && next && <p className="muted">{onlyLine(which, items)}</p>}
      <p className="btns">
        {ahead.length > 0 && <button className="btn" type="button" onClick={() => onGo(ahead)}>{today.waiting ? "A few more" : `Practise ${ahead.length === 1 ? "one" : ahead.length} ahead anyway`}</button>}
        {chosen && <a className="btn" href={hrefFor.practice()}>Everything instead</a>}
      </p>
    </section>
  );
}

/** What to practise, and hearing it. Closed, unless a choice was made. */
function Options({ shelf, which, perDay, now }: { shelf: Shelf; which: Which; perDay: number; now: number }) {
  const [aloud, setOn] = useState(aloudOn), [open, setOpen] = useState(!!(which.docId || which.only || which.ids));
  const counts = useMemo(() => choices(shelf.cards, perDay, now), [shelf, perDay, now]), count = (k: string) => (counts.get(k) ? ` (${counts.get(k)})` : "");
  const used = new Set(shelf.cards.map((c) => c.docId)), items = shelf.recent.filter((x) => used.has(x.id));
  const pick = (v: string) => navigate(hrefFor.practice(paramsOf(v === "words" || v === "missed" ? { only: v } : v ? { docId: v.slice(4) } : {})), { replace: true });
  return (
    <details className="pr-fold" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="pr-row"><span>Options</span><Icon name="chevron" /></summary>
      <label className="field pr-which">What to practise
        <select value={which.ids ? "idea" : which.docId ? `doc:${which.docId}` : which.only ?? ""} onChange={(e) => pick(e.target.value)}>
          <option value="">Everything{count("")}</option>
          {which.ids && <option value="idea">Only one idea</option>}
          <option value="words">Only words{count("words")}</option>
          <option value="missed">Only what I missed lately{count("missed")}</option>
          {items.length > 0 && <optgroup label="Only from">{items.map((x) => <option key={x.id} value={`doc:${x.id}`}>{named(x.title)}{count(x.id)}</option>)}</optgroup>}
        </select>
      </label>
      {canSpeak() && <div className="pr-set"><span>Read the questions aloud</span><Switch name="Read the questions aloud" on={aloud} onChange={(on) => { setAloud(on); setOn(on); }} /></div>}
      <p className="muted">How often flashcards come back and how many a day: <a href={hrefFor.settings("learning")}>Learning settings</a></p>
    </details>
  );
}

/** Nobody has cards at the beginning: say what makes one, offer to make them from what is marked, and where to try it. */
function NoCards({ shelf, settings, onWrite, onMade }: { shelf: Shelf; settings: Settings; onWrite(): void; onMade(made: Highlight[]): void }) {
  const item = shelf.goOn ?? shelf.recent[0], { plan } = settings.recall;
  return (
    <section className="pr-now">
      <h2>No flashcards yet</h2>
      <p>{howToMake(settings.meanings, settings.colors)} Paperdesk then asks you {inDays(1)}, and again after {plan === "fixed" ? "3, 7 and 30 days" : "longer and longer waits"}, so it stays with you.</p>
      <FromHighlights shelf={shelf} meanings={settings.meanings} onMade={onMade} other={<>
        <a className="btn primary pr-go" href={item ? hrefFor.read(item.id) : hrefFor.add()}>{item ? "Try it now" : "Add something to read"}</a>
        {item && <p className="muted">This opens {named(item.title, 90)}.</p>}
      </>} />
      <p className="btns"><button className="btn" type="button" onClick={onWrite}>Write a flashcard yourself</button></p>
    </section>
  );
}
