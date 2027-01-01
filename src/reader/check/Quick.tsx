// "One quick question about “What helps”?" It waits at the bottom like every offer, once for a section and never more
// than one every few minutes. The question itself is a small card there, so the page stays where it is.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Section } from "../kit";
import { short } from "../kit";
import { messageFor } from "../../ui/errors";
import { CardFace } from "../../ui/practice/CardFace";
import { verdictOf } from "../../ui/practice/grade";
import { InDock } from "../dock";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { unitsOf } from "../units";
import type { Ask } from "./asks";
import { notToday, offered, oneAsk, tooSoon, watchSections } from "./after";
import { comeBack } from "./save";
import { missing } from "./Steps";
import { hasKeyboard } from "./turn";
import type { Voice } from "./voice";

const OFFER = "quick-question";
/** It leaves by itself when nobody takes it up. */
const SECONDS = 40;

interface One { q: Ask; title: string }

/** `asked`: the sections (by where they begin) that were asked about in this visit. `busy`: a check is open. */
export function AfterSection({ asked, busy, voice }: { asked: RefObject<Set<number>>; busy: boolean; voice: Voice }) {
  const r = useReader(), { api, attention, offers, withdraw } = r, [one, setOne] = useState<One | null>(null), [off, setOff] = useState(notToday.get);
  const on = !off && (r.settings.recall.questions || !!r.visit?.preset.questions);
  const ended = useRef((_: Section) => {});
  ended.current = (s) => void (async () => {
    const free = () => !busy && !one && !r.sheet && !r.offers.length;
    if (!api || !attention || !free() || asked.current.has(s.start) || tooSoon(attention)) return;
    const q = await oneAsk(api, r.doc.id, s);
    // A section offer (for example Hermes) can arrive while the cards are being read.
    if (!q || tooSoon(attention)) return;
    const title = s.el ? s.title : "";
    asked.current.add(s.start); offered(attention);
    r.offer({
      id: OFFER, icon: "bulb", priority: -1, seconds: SECONDS, text: `One quick question about ${title ? `“${short(title, 40)}”` : "what you just read"}?`,
      actions: [{ label: "Ask me", run: () => setOne({ q, title }) }, { label: "Not today", run: () => { notToday.set(); setOff(true); } }],
    });
  })();
  useEffect(() => (on && api && attention ? watchSections(api, attention, (s) => ended.current(s)) : undefined), [on, api, attention]);
  // Anything else that is offered goes first, and later the moment for the question has passed. So it has when a check was opened.
  const waits = offers.some((o) => o.id === OFFER);
  useEffect(() => { if (waits && (busy || !on || offers.length > 1)) withdraw(OFFER); }, [waits, busy, on, offers.length, withdraw]);
  useEffect(() => () => withdraw(OFFER), [withdraw]);
  // The whole check takes the place of the one question.
  useEffect(() => { if (busy) setOne(null); }, [busy]);
  return one && !busy ? <Quick {...one} voice={voice} onEnd={() => setOne(null)} /> : null;
}

function Quick({ q, title, voice, onEnd }: One & { voice: Voice; onEnd(): void }) {
  const r = useReader(), { api, doc, emit, toast } = r, { card } = q;
  const [shown, setShown] = useState(false), [tried, setTried] = useState<string[]>([]), box = useRef<HTMLElement>(null), over = useRef(false);
  const verdict = shown ? verdictOf(card, tried) : null, known = verdict === "right" || verdict === "typo", typed = tried.some((t) => t.trim());

  useEffect(() => voice.hold(), [voice]);

  /** What an answer leads to, once. */
  const count = (right: boolean) => {
    if (over.current) return;
    over.current = true;
    emit("answered", { right, ...(title ? { section: title } : {}) });
    if (right) return;
    void comeBack(doc.id, q).then((back) => back && toast("It will come back tomorrow", false, back.undo ? { label: "Undo", run: () => void back.undo() } : undefined),
      (e) => toast(`Couldn’t keep it for tomorrow. ${messageFor(e)}`, true));
  };
  const finish = (right?: boolean) => { if (right !== undefined) count(right); onEnd(); voice.goOn(); };
  // However it is left (also when a check takes its place), an answer that was given still counts.
  const settle = useRef(() => {});
  settle.current = () => { if (verdict) count(known); };
  useLayoutEffect(() => () => settle.current(), []);
  const leave = () => finish(), latest = useRef(leave);
  latest.current = leave;
  // Reading on is an answer too: a screen further the card makes way.
  useEffect(() => {
    const y = window.scrollY, on = () => { if (Math.abs(window.scrollY - y) > window.innerHeight && !box.current?.contains(document.activeElement)) latest.current(); };
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useLayoutEffect(() => {
    const find = (s: string) => box.current?.querySelector<HTMLElement>(s), to = shown ? find("[data-answer]") : (hasKeyboard() && find(".pc-gap")) || find("[data-ask]");
    to?.focus({ preventScroll: true });
    if (shown) to?.scrollIntoView?.({ block: "nearest" });
  }, [shown]);

  const show = (t?: string[]) => { if (t) setTried(t); setShown(true); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const el = e.target as Element, field = el.closest("input"), press = (s: string, i = 0) => { const b = box.current?.querySelectorAll<HTMLButtonElement>(s)[i]; if (b) { e.preventDefault(); if (!e.repeat) b.click(); } };
    e.stopPropagation(); // the page would mark a sentence with 1, or turn a page with Space
    if (e.key === "Escape") leave();
    else if (field || e.ctrlKey || e.metaKey || e.altKey) return;
    else if ((e.key === " " || e.key === "Enter") && !el.closest("button")) press("[data-main]");
    else if (/^[1-9]$/.test(e.key)) press(shown ? `[aria-keyshortcuts="${e.key}"]` : ".pc-options button", shown ? 0 : Number(e.key) - 1);
  };
  return (
    <InDock place="offer">
      <section className="ck-quick" ref={box} aria-label={title ? `One quick question about “${title}”` : "One quick question"} onKeyDown={onKeyDown}>
        <header>
          <span>{card.kind === "cloze" ? missing(card.front) : "One quick question"}</span>
          <button type="button" className="rx-x" aria-label="Close the question" onClick={leave}><Icon name="x" /></button>
        </header>
        <div className="ck-quick-body" data-shown={shown || undefined}>
          {q.lead && <p className="ck-before">{q.lead}</p>}
          <CardFace card={card} shown={shown} tried={tried} lang={unitsOf(api!).lang} onTry={setTried} onShow={show} />
        </div>
        <div className="ck-foot is-both">
          {!shown ? <button type="button" className={`rx-btn${typed ? " is-main" : ""}`} data-main onClick={() => show()}>{typed ? "Check it" : "Show me"}</button>
            : verdict ? <button type="button" className="rx-btn is-main" data-main onClick={leave}>Go on reading</button>
              : <>
                <button type="button" className="rx-btn" aria-keyshortcuts="1" onClick={() => finish(false)}>Missed it</button>
                <button type="button" className="rx-btn" aria-keyshortcuts="2" onClick={() => finish(true)}>Had it</button>
              </>}
        </div>
      </section>
    </InDock>
  );
}
