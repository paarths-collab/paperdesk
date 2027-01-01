// The reading aids on the normal page: dynamic highlighting, spotlight, bold beginnings, a ruler and finger tracking.
// Each can be switched on by itself or together with the others, and they all go by the same place in the text
// (guide.ts). Their switches are in "Ways to read"; the keys and gestures are in lib/commands.ts.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Place } from "../../lib/search";
import type { ReadingModes } from "../../lib/types";
import { prefs } from "../../ui/prefs";
import { useCommand, useReader, useReaderEvent } from "../reader";
import { unitsOf } from "../units";
import { Bold } from "./Bold";
import { pointedAt } from "./eyes";
import { Finger } from "./Finger";
import { GuideBar } from "./GuideBar";
import { mark } from "./mark";
import { useMark } from "./paint";
import { Ruler } from "./Ruler";
import { Spotlight, useLit } from "./Spotlight";
import { nextSpeed } from "./timing";
import { choosing, covered, useGuide } from "./useGuide";
import { useNear } from "./useNear";
import "./modes.css";

const KIND = "reader:guide-kind";
/** The kind of guide used last on this device: G brings that one back. */
const lastKind = (): ReadingModes["guide"] => { const k = prefs.get(KIND); return k === "phrase" || k === "paragraph" ? k : "sentence"; };
/** With no guide, a paragraph that was gone to is marked for this long, to find it. */
const FLASH_MS = 1400;

export function Modes() {
  const r = useReader(), { api } = r, m = r.settings.modes;
  // First of all, so that the page is measured the way it is going to look.
  useModeNames(m);
  const g = useGuide(), { guide, unit, voice, on, wanted } = g;
  const near = useNear(m.spotlight || m.bionic), lit = useLit(m.spotlight, unit, near);
  const [flash, setFlash] = useState<Place | null>(null), [pointed, setPointed] = useState<Place | null>(null);
  const speaking = () => !!api?.narrator.state().playing;
  const latest = useRef(m);
  latest.current = m;
  const set = (patch: Partial<ReadingModes>) => r.onSettings({ modes: { ...latest.current, ...patch } });
  // While the player is there, its buttons are enough: the guide's bar makes way, also while the voice waits.
  const player = !!r.narr?.active;
  useEffect(() => { if (player) guide?.pause(); }, [player, guide]);

  useEffect(() => { if (m.guide !== "off") prefs.set(KIND, m.guide); }, [m.guide]);
  useEffect(() => { if (!m.finger) setPointed(null); }, [m.finger]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(t);
  }, [flash]);
  useMark("kit-guide", on ? unit : wanted ? null : flash, 1);
  // One place at a time: once the guide or the spotlight is somewhere else, the finger's phrase is history.
  const inside = !pointed || !unit || !wanted || (pointed[0] >= unit[0] && pointed[1] <= unit[1]);
  useMark("kit-finger", !inside || (on && pointed === unit) ? null : pointed, 1);
  useTap(wanted && !!guide, (offset) => { if (!speaking()) guide?.put(offset); });

  const step = (by: 1 | -1) => { const to = guide?.step(by) ?? null; if (!wanted) setFlash(to); };
  const go = (by: 1 | -1) => { if (!guide || speaking()) return false; step(by); };
  // A page was turned: the mark goes to where the new one begins.
  useReaderEvent("turned", (offset) => guide?.jump(offset));
  useCommand("next", () => go(1));
  useCommand("previous", () => go(-1));
  const speed = (by: 1 | -1) => { const wpm = nextSpeed(latest.current.wpm, by); set({ wpm }); return wpm; };
  const pace = (by: 1 | -1) => { if (!on || speaking()) return false; r.toast(`${speed(by)} words a minute`); };
  useCommand("faster", () => pace(1));
  useCommand("slower", () => pace(-1));
  useCommand("mark", (arg) => mark(r, arg, wanted && unit ? { place: unit, whole: on } : null));

  const say = (what: string, now: boolean, are = "is") => r.toast(`${what} ${are} ${now ? "on" : "off"}`);
  useCommand("guide", () => {
    // Only code, tables or pictures: saying it is on would leave someone looking for a mark that never comes.
    if (!on && api && !unitsOf(api).blocks.some((b) => !b.heading)) return r.toast("There’s nothing here to mark sentence by sentence");
    set({ guide: on ? "off" : lastKind() });
    say("Dynamic highlighting", !on);
  });
  useCommand("spotlight", () => { set({ spotlight: !m.spotlight }); say("Spotlight", !m.spotlight); });
  useCommand("bionic", () => { set({ bionic: !m.bionic }); say("Bold beginnings", !m.bionic, "are"); });
  useCommand("ruler", () => { set({ ruler: !m.ruler }); say("Reading ruler", !m.ruler); });
  useCommand("finger", () => { set({ finger: !m.finger }); say("Finger tracking", !m.finger); });
  const off = () => {
    const was = m.guide;
    set({ guide: "off" });
    r.toast("Dynamic highlighting is off", false, { label: "Undo", run: () => set({ guide: was }) });
  };

  /** The guide comes along with the finger, but not with a mouse that is only in the way while it moves by itself. */
  const point = (phrase: Place | null, offset: number, by: string) => {
    setPointed(phrase);
    if (phrase && !speaking() && !(g.moving && by === "mouse")) guide?.put(offset);
  };
  if (!guide) return null;
  return (
    <>
      {m.spotlight && <Spotlight lit={lit} near={near} />}
      {m.bionic && <Bold lit={lit} near={near} />}
      {m.ruler && <Ruler target={on || voice ? unit : pointed} voice={voice} fixed={on || !!r.narr?.playing} boxOf={guide.boxOf} />}
      {m.finger && <Finger onPoint={point} />}
      {on && !voice && !player && <GuideBar moving={g.moving} wpm={m.wpm} onStep={step} onToggle={guide.toggle} onSpeed={speed} onOff={off} />}
    </>
  );
}

/** Says on the page which aids are on, for the styles: <html data-modes="guide ruler">. */
function useModeNames(m: ReadingModes): void {
  const names = [m.guide !== "off" && "guide", m.spotlight && "spotlight", m.bionic && "bionic", m.ruler && "ruler", m.finger && "finger"].filter(Boolean).join(" ");
  // Written in one go, and only when it changes. Taken off and put back, the whole page is styled and laid out twice
  // (the ruler measures in between): seconds in a long book.
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    if (!names) delete dataset.modes;
    else if (dataset.modes !== names) dataset.modes = names;
  }, [names]);
  useLayoutEffect(() => () => { delete document.documentElement.dataset.modes; }, []);
}

/** These do something themselves when they are tapped. */
const BUSY = "a, button, input, textarea, select, label, summary, figure, img, svg, video, audio, table, [role=button]";
/** A plain tap or click on a word: not on a link, a picture or a highlight, not while selecting, and not one that only closes something. */
function useTap(on: boolean, onTap: (offset: number) => void): void {
  const { api } = useReader(), latest = useRef(onTap);
  latest.current = onTap;
  useEffect(() => {
    if (!api || !on) return;
    let closing = false;
    const down = () => { closing = choosing(api.root) || covered() || !!document.querySelector(".kit-toolbar.is-open"); };
    const tap = (e: MouseEvent) => {
      if (closing || choosing(api.root) || e.defaultPrevented || (e.target as Element).closest(BUSY)) return;
      const offset = pointedAt(api, e.clientX, e.clientY);
      if (offset >= 0 && !api.highlights.some(({ _pos: p }) => p && p[0] <= offset && offset < p[1])) latest.current(offset);
    };
    document.addEventListener("pointerdown", down, true);
    api.root.addEventListener("click", tap);
    return () => { document.removeEventListener("pointerdown", down, true); api.root.removeEventListener("click", tap); };
  }, [api, on]);
}
