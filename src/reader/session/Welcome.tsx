// "Welcome back. The story so far first?" and "2 questions from last time, one minute.": one offer at a time, when an item
// is opened again after a while. Whoever just starts reading isn't asked a second time.
import { useEffect, useRef } from "react";
import { getPosition } from "../../lib/repo";
import { listCards, listSessions } from "../../lib/study";
import { todays } from "../../ui/practice/sitting";
import { useReader } from "../reader";
import type { Sitting } from "./makeSitting";
import { questionsSaid, whatHelps, type Help } from "./comingBack";

const MONTH_MS = 30 * 86_400_000;
/** What each of them opens. */
const OPENS = { recap: "recap", questions: "check" } as const;
/** An offer nobody answers goes away by itself. */
const SECONDS = 40;
/** Opened at a highlight or a passage: that is looking something up, not reading on. */
const lookingUp = () => /[?&](h|at)=/.test(location.hash);

export function Welcome({ sitting }: { sitting: Sitting }) {
  const r = useReader(), latest = useRef(r), { api, doc } = r, { stay } = sitting;
  latest.current = r;
  /** What to do once the recap is closed. */
  const after = useRef<(() => void) | null>(null), recapping = useRef(false);

  useEffect(() => {
    if (!api || stay.greeted) return;
    const now = Date.now(), quiet = lookingUp() || !!latest.current.start?.do;
    let live = true;
    /** Offers the first of these; × leads to the next one, but running out of time doesn't. */
    const offer = ([first, ...rest]: Help[], due: number) => {
      if (!first || !live) return;
      const shown = Date.now(), next = () => offer(rest, due), { offer: show, run } = latest.current;
      const go = () => {
        if (api.narrator.state().playing) api.narrator.pause();
        if (first === "questions") run("check", { text: "due" });
        else if (run("recap")) after.current = next;
        else next();
      };
      show({
        id: "welcome", icon: first === "recap" ? "history" : "cards", text: first === "recap" ? "Welcome back. The story so far first?" : questionsSaid(due),
        actions: [{ label: first === "recap" ? "Show me" : "Ask me", run: go }], seconds: SECONDS, onDismiss: () => { if (Date.now() - shown < SECONDS * 1000) next(); },
      });
    };
    void (async () => {
      const [sessions, cards] = await Promise.all([listSessions(now - MONTH_MS), listCards()]), place = await getPosition(doc.id);
      if (!live || stay.greeted) return;
      stay.greeted = true;
      if (quiet) return;
      const due = todays(cards, latest.current.settings.recall.perDay, now, { docId: doc.id }).cards;
      const mine = new Set(Object.values(stay.parts).map((p) => p.id)), ends = sessions.filter((s) => s.docId === doc.id && !mine.has(s.id)).map((s) => s.end);
      // Someone who has scrolled by now has just saved their place again: that says nothing about the last time.
      const saved = place && place.updatedAt < now && !stay.before ? place.updatedAt : 0;
      const helps = whatHelps({ now, lastRead: Math.max(saved, stay.before, ...ends), progress: place?.progress ?? doc.progress, done: doc.done, due: due.length });
      offer(helps.filter((help) => latest.current.can(OPENS[help])), due.length);
    })().catch(() => { /* nothing to go by: nothing to offer */ });
    return () => { live = false; };
  }, [api, stay]); // eslint-disable-line react-hooks/exhaustive-deps

  const { sheet, window: view, withdraw } = r;
  useEffect(() => {
    if (sheet === "recap") recapping.current = true;
    else if (recapping.current && !sheet) { recapping.current = false; after.current?.(); after.current = null; }
  }, [sheet]);
  // Reading in another view by now: the moment has passed.
  useEffect(() => { if (view) withdraw("welcome"); }, [view, withdraw]);
  return null;
}
