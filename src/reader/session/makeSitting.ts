// Everything a sitting does, apart from how it looks: it keeps the record of the visit, runs a short session, finds
// the place to stop, and sums up at the end. One is made for each view of the reader; what has to outlive a change of
// look is in the visit itself (record.ts).
import type { Place } from "../../lib/search";
import { modeNames } from "../../lib/reading";
import type { NarrationState } from "../kit";
import { sectionHere } from "../passage";
import type { Reader } from "../reader";
import { unitsOf } from "../units";
import { atEnd, pendingWords, placeOf, speedOf } from "./look";
import { bringBack } from "./leaving";
import { add, freshSeen, msOf, save, stayWith, wordsOf, type Seen, type Stay } from "./record";
import { aBitMore, due, extend, nearlyUp, runSaid, startRun, stopSaid, type Run } from "./run";
import { clearPlace, startAfter, startAgain, type Stop } from "./stopping";
import { takeTurns } from "./turn";

/** How often what changed is saved while someone reads. */
export const SAVE_MS = 20_000;
/** One look at the clock covers this much at most: after a pause nobody was reading in between… */
const STEP_MS = 2000;
/** … except when the voice read on in a tab in the background, whose clock may only tick once a minute. */
const HEARD_MS = 65_000;
/** Someone who reads on this long past the offer to stop has answered it. */
const READ_ON_MS = 45_000;
/** Within this time after a view went away, it was only the look that changed. */
const REMADE_MS = 3000;

/** What the end card says. */
export interface Ending {
  ms: number;
  words: number;
  /** Highlights made. */
  marks: number;
  /** The words to begin with next time (null at the very end). */
  next: Place | null;
  /** Words from there to the end. */
  left: number;
  /** Where it was still clear. */
  clear: number;
}

export interface Sitting {
  /** The visit going on (a new one after a long pause). */
  readonly stay: Stay;
  /** Set while the end card is up. */
  readonly ending: Ending | null;
  /** Their own reading speed from the last weeks, in words a minute (0 = not known yet). */
  own: number;
  /** Follows the reader until the function it returns is called. */
  follow(): () => void;
  /** `mood`: a mood asks for it. A session the person started themselves goes on then. */
  begin(minutes: number, until?: number, mood?: boolean): void;
  /** The mood is over: its session goes, without an end card. */
  drop(): void;
  /** The mood was kept: its session is the person's own from now on. */
  adopt(): void;
  pause(): void;
  goOn(): void;
  more(minutes: number): void;
  /** Ends the session, or the visit so far, and shows the end card. */
  finish(stop?: Stop | null): void;
  /** The end card was closed. */
  close(): void;
  save(): Promise<void>;
  /** The place being read, and the speed in letters a millisecond. */
  place(): number;
  speed(): number;
  onVoice(s: NarrationState): void;
  onWord(p: Place | null): void;
}

export function makeSitting(reader: () => Reader, changed: () => void): Sitting {
  const { doc } = reader();
  let stay = stayWith(doc.id), seen: Seen = freshSeen(null), ending: Ending | null = null;
  let last = Date.now(), still = 0, spoke = false, unticked = 0;
  // Since the offer to stop: how long they read on, and what was on screen then. And how far the voice has got.
  let readOn = 0, offeredAt = -1, voiceAt = -1;

  const speed = () => speedOf(reader(), sitting.own);
  const place = () => placeOf(reader(), still, speed());
  const keep = () => save(stay).catch(() => { /* tried again the next time */ });

  /** About once a second while someone reads or listens. */
  function tick(mine: () => boolean) {
    const r = reader(), { api, attention } = r;
    if (!api || !attention) return;
    const now = Date.now(), playing = api.narrator.state().playing, ms = Math.min(now - last, playing && spoke ? HEARD_MS : STEP_MS);
    if (playing && spoke) { unticked += Math.max(0, ms - STEP_MS); voiceAt = api.narrator.at()?.[1] ?? voiceAt; }
    last = now; spoke = playing;
    const current = stayWith(doc.id, now);
    if (current !== stay) {
      void keep();
      seen = freshSeen(stay, seen); stay = current; still = 0;
      changed();
    }
    // Someone choosing a time, or looking at the end card, isn't reading.
    const doing = r.sheet === "session" ? null : r.window === "check" ? "recall" : "read";
    // (Asked for once: under a sheet, finding the top line takes the browser a while in a long book.)
    const top = attention.here(), at = attention.exact() ?? (atEnd(api) ? api.text().length : top);
    still = at !== seen.at ? 0 : doing === "read" ? still + ms : still;
    const heard = attention.heard, counts = mine();
    add(stay, seen, {
      now, at, top, doing, read: attention.read, heard: { ms: heard.ms + unticked, words: heard.words }, pending: pendingWords(r, top, still, speed()),
      modes: [...modeNames(r.settings.modes), ...(r.window === "sentence" || r.window === "speed" ? [r.window] : []), ...(r.window === "sentence" ? ["one-sentence"] : [])], mood: r.visit?.preset.id ?? "",
    }, counts);
    if (counts) advance(ms);
  }

  function advance(ms: number) {
    const r = reader(), run = stay.run;
    if (!run || run.phase === "paused" || r.sheet === "session") return;
    const before = runSaid(run);
    run.spent += ms;
    if (run.phase === "on") look();
    else if (run.phase === "offered") {
      // Seen only now: words that were moving have stopped, and may have gone back to the start of their sentence.
      const top = r.attention?.here() ?? -1;
      if (offeredAt < 0) offeredAt = top; else if (top !== offeredAt && (readOn += ms) >= READ_ON_MS) letGo();
    }
    if (runSaid(run) !== before) changed();
  }
  /** Is this the place to stop? */
  function look() {
    const r = reader(), run = stay.run, { api } = r;
    if (!api || run?.phase !== "on" || !(nearlyUp(run) || atEnd(api))) return;
    const now = place(), pace = speed();
    if (run.until !== null) run.total = run.spent + Math.max(0, run.until - now) / pace;
    const stop = due(run, unitsOf(api), now, pace);
    if (stop) offerStop(stop);
  }
  function offerStop(stop: Stop) {
    const r = reader(), run = stay.run;
    if (!run || !r.api) return;
    if (r.api.narrator.state().playing) { r.api.narrator.pause(); run.hushed = true; }
    // The words, the sentences and the highlighting wait too.
    r.emit("rest", "wait"); run.rested = true;
    run.phase = "offered"; run.stop = stop;
    readOn = 0; offeredAt = -1; voiceAt = -1;
    r.offer({
      id: "stop", icon: "clock", priority: 5, text: stopSaid(run, stop),
      actions: stop.kind === "end" ? [{ label: "Finish", run: () => sitting.finish(stop) }]
        : [{ label: "Stop here", run: () => sitting.finish(stop) }, { label: "A bit more", run: () => sitting.more(aBitMore(run)) }],
      // Not now: they read on without a clock.
      onDismiss: () => { stay.run = null; wake(run); changed(); },
    });
    changed();
  }
  /** They read on: the offer goes, and the little bar says that the time is over. */
  function letGo() {
    const run = stay.run;
    if (run) { run.phase = "over"; run.hushed = false; rest(run, "forget"); }
    reader().withdraw("stop");
    changed();
  }
  /** What waited for the offer to stop may go on, or is left as it is. */
  function rest(run: Run, how: "go" | "forget") {
    if (run.rested) reader().emit("rest", how);
    run.rested = false;
  }
  /** The voice goes on when it was paused here, and what else moved by itself. */
  function wake(run: Run) {
    if (run.hushed) reader().api?.narrator.play();
    run.hushed = false;
    rest(run, "go");
  }

  const sitting: Sitting = {
    get stay() { return stay; },
    get ending() { return ending; },
    own: 0,
    follow() {
      const { attention } = reader(), turn = takeTurns(doc.id);
      bringBack().catch(() => { /* it stays put aside until the next time */ });
      seen = freshSeen(stay); last = Date.now(); still = 0; spoke = false; unticked = 0;
      const run = stay.run;
      if (run) {
        run.hushed = run.rested = false; // what was moving belongs to the view that went away
        const reopened = Date.now() - stay.left > REMADE_MS;
        if (run.phase === "offered" && run.stop && !reopened) offerStop(run.stop);
        else if (reopened && (run.phase === "offered" || run.phase === "over")) { stay.run = null; changed(); }
      }
      const off = attention?.on(() => tick(turn.take));
      const timer = setInterval(() => void keep(), SAVE_MS), hidden = () => { if (document.visibilityState === "hidden") void keep(); }, leaving = () => void keep();
      document.addEventListener("visibilitychange", hidden);
      window.addEventListener("pagehide", leaving);
      return () => {
        off?.(); turn.stop(); clearInterval(timer);
        document.removeEventListener("visibilitychange", hidden);
        window.removeEventListener("pagehide", leaving);
        stay.left = Date.now();
        void keep();
      };
    },
    begin(minutes, until, mood) {
      const r = reader();
      if (mood && stay.run && !stay.run.mood && stay.run.phase !== "over") return;
      if (stay.run) rest(stay.run, "go");
      stay.run = { ...startRun(minutes, { until, from: place(), words: wordsOf(stay), now: Date.now() }), mood };
      stay.goalMinutes += minutes;
      ending = null;
      r.withdraw("stop");
      if (r.sheet === "session") r.setSheet(null);
      changed();
    },
    pause() {
      const run = stay.run, voice = reader().api?.narrator;
      if (!run) return;
      run.phase = "paused";
      if (voice?.state().playing) { voice.pause(); run.hushed = true; }
      changed();
    },
    goOn() {
      const run = stay.run;
      if (!run) return;
      run.phase = "on";
      wake(run);
      changed();
    },
    more(minutes) {
      const run = stay.run;
      if (!run) return;
      extend(run, minutes);
      stay.goalMinutes += minutes;
      reader().withdraw("stop");
      if (run.phase === "on") wake(run);
      changed();
    },
    drop() {
      if (!stay.run?.mood) return;
      stay.goalMinutes -= stay.run.total / 60_000;
      rest(stay.run, "go");
      stay.run = null;
      reader().withdraw("stop");
      changed();
    },
    adopt() { if (stay.run) stay.run.mood = false; },
    finish(stop = null) {
      const r = reader(), { api, attention } = r, run = stay.run;
      if (!api || !attention) return;
      const units = unitsOf(api), now = place(), pace = speed(), length = Math.max(1, api.text().length);
      // They may have read on for a while before pressing "Stop here".
      const there = stop && now - stop.at < READ_ON_MS * pace ? stop : null, next = there ? startAfter(units, there) : startAgain(units, now);
      const began = run?.from ?? stay.parts.read?.from ?? stay.parts.listen?.from ?? 0, section = sectionHere(r, Math.max(0, (there?.at ?? now) - 1))?.start ?? 0;
      ending = {
        ms: run?.spent ?? msOf(stay), words: Math.max(0, wordsOf(stay) - (run?.words ?? 0)), marks: r.list.filter((h) => h.created >= (run?.began ?? stay.began)).length,
        next, left: next ? Math.round(api.totalWords * (1 - next[0] / length)) : 0,
        clear: clearPlace(units, { steady: attention.steady(), place: now, from: Math.max(began, section) }),
      };
      if (api.narrator.state().playing) api.narrator.pause();
      if (run) rest(run, "forget");
      stay.run = null;
      r.withdraw("stop");
      // The page goes to where the card says the next time begins, and so that is where it opens. From a view over the
      // whole window that can be a long way, and then it is put there: a page flying past behind the card is unrest.
      if (next && r.window) window.scrollTo(0, api.yOf(next[0]) ?? window.scrollY);
      if (next) api.goTo(next[0], { remember: false });
      if (r.window) r.setSheet(null);
      r.setSheet("session");
      void keep();
      changed();
    },
    close() { if (ending) { ending = null; changed(); } },
    save: keep,
    place, speed,
    onVoice(s) {
      const run = stay.run, { api } = reader();
      // (A passage read as help is not reading on.)
      if (!api || !run || s.aside) return;
      if (s.playing) {
        // Started by hand: a paused session goes on with it, and an offer to stop has been answered.
        if (run.phase === "paused") { run.hushed = false; run.phase = "on"; changed(); }
        else if (run.phase === "offered") { run.hushed = false; letGo(); }
        // Read to again after the time was over: what waited stays waiting.
        else if (run.phase === "over") rest(run, "forget");
        // A new paragraph: said before it is spoken, so a moment later there is still time to be quiet.
        else if (run.phase === "on") queueMicrotask(look);
        return;
      }
      const blocks = unitsOf(api).blocks, end = blocks[blocks.length - 1]?.end ?? 0;
      if (s.ended === "text" && run.phase === "on" && voiceAt >= end - 40) offerStop({ at: end, kind: "end" });
    },
    onWord(p) {
      const run = stay.run;
      if (!p) return;
      voiceAt = p[1];
      const stop = run?.phase !== "on" ? null : run.until !== null ? { at: run.until, kind: "section" as const } : run.stop;
      if (stop && p[0] >= stop.at) offerStop(stop);
    },
  };
  return sitting;
}
