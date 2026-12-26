// "Main points of the part you finished?" For those who asked to be questioned as they read: offered once for a
// section, after a quiet moment, and only when the check's one question didn't come (never both). "Not today" to the
// question quiets this too, and the two keep their distance from each other.
import { useEffect, useRef } from "react";
import { notToday, offered, tooSoon, watchSections } from "../check/after";
import { short } from "../kit";
import { useReader } from "../reader";

const OFFER = "main-points";
/** The check's own offer: when it comes, this part has had its moment. */
const QUESTION = "quick-question";
/** Seconds of reading to wait after a section's end, and how long after that it is too late. */
const QUIET = 8, LATE = 60;

interface Waiting { start: number; title: string; seconds: number }

export function useMainPointsOffer(): void {
  const r = useReader(), { api, attention, offers, withdraw } = r, latest = useRef(r);
  latest.current = r;
  const on = r.settings.recall.questions || !!r.visit?.preset.questions;
  const waiting = useRef<Waiting | null>(null), had = useRef(new Set<number>());

  useEffect(() => {
    if (!on || !api || !attention) return;
    const off = watchSections(api, attention, (s) => { if (!had.current.has(s.start)) waiting.current = { start: s.start, title: s.el ? s.title : "", seconds: 0 }; });
    const tick = attention.on(() => {
      const w = waiting.current, { offers, sheet, offer, run } = latest.current;
      if (!w) return;
      const asked = offers.some((o) => o.id === QUESTION);
      if (!asked && (++w.seconds < QUIET || sheet || offers.length) && w.seconds < LATE) return;
      waiting.current = null;
      had.current.add(w.start);
      // At the very end there is the card for finishing instead.
      if (asked || w.seconds >= LATE || api.progress >= 0.995 || notToday.get() || tooSoon(attention)) return;
      offered(attention);
      offer({
        id: OFFER, icon: "points", priority: -3, seconds: 30, text: w.title ? `Main points of “${short(w.title, 40)}”?` : "Main points of what you just read?",
        actions: [{ label: "Show them", run: () => { run("digest", { offset: w.start }); } }],
      });
    });
    return () => { off(); tick(); waiting.current = null; };
  }, [on, api, attention]);

  // The question has come for this section, also when it is answered or refused before the next look.
  const questioned = offers.some((o) => o.id === QUESTION);
  useEffect(() => {
    if (!questioned || !waiting.current) return;
    had.current.add(waiting.current.start);
    waiting.current = null;
  }, [questioned]);

  // Whatever else is offered goes first; by then this moment has passed.
  const other = offers.length > 1 && offers.some((o) => o.id === OFFER);
  useEffect(() => { if (other) withdraw(OFFER); }, [other, withdraw]);
  useEffect(() => () => withdraw(OFFER), [withdraw]);
}
