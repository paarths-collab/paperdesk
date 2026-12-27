// Reading help: one button that is always there, with six ways out of being stuck. Each helps within one tap and
// without AI. It is also behind the commands rescue, explain, recap and visual, so keys, gestures, the button for
// selected words and other parts of the reader all lead to the same place.
import { useEffect, useRef, useState } from "react";
import { askIfUnknown } from "../../lib/ai";
import { moodOf } from "../../lib/presets";
import type { Place } from "../../lib/search";
import { useAiHelp } from "../aiHelp";
import { beginPreset } from "../extras";
import { selected, type Here } from "../passage";
import { useCommand, useKitEvent, usePassageAction, useReader, type CommandArg, type SheetId } from "../reader";
import { Sheet, Tile } from "../sheet";
import { backWords, furtherBack, momentOf, showPlace, wayBack, type Moment, type WayBack } from "./about";
import { Explain } from "./Explain";
import { MainPoints } from "../digest/MainPoints";
import { Visual } from "./Visual";
import "./rescue.css";

const MINE = ["rescue", "explain", "recap", "digest", "visual"] as const;
/** Other sheets that ask for reading or writing: listening and writing at once is hard, so the voice waits for them too. */
const WRITING = new Set<SheetId>(["card", "task", "define", "saynote", "act", "overview", "hermes", "learning"]);
type Mine = (typeof MINE)[number];
interface Asked { n: number; moment: Moment; /** “Draw it for me” was pressed. */ draw: boolean; /** A part picked in the contents, for its main points. */ offset?: number }

export function Rescue() {
  const r = useReader(), { api, setSheet } = r, ai = useAiHelp(), [asked, setAsked] = useState<Asked | null>(null), n = useRef(0), held = useHeld();
  const open = (id: Mine, arg: CommandArg) => {
    const moment = momentOf(r, arg, id === "rescue" ? held() : null);
    if (!moment) { r.toast("There’s no text here to help with"); return; }
    window.getSelection()?.removeAllRanges();
    api?.hideToolbar(); api?.closePopover();
    askIfUnknown();
    setAsked({ n: ++n.current, moment, draw: false, offset: arg.offset });
    setSheet(id);
  };
  useCommand("rescue", (arg) => open("rescue", arg));
  useCommand("explain", (arg) => open("explain", arg));
  useCommand("recap", (arg) => open("recap", arg));
  useCommand("digest", (arg) => open("digest", arg));
  useCommand("visual", (arg) => open("visual", arg));
  usePassageAction({ id: "explain", label: "Explain", icon: "bulb", title: "Explain it (E)", run: ({ start, end }) => open("explain", { offset: start, end }) }, 1);

  // The voice waits while someone reads in one of these sheets, and goes on from there afterwards.
  const mine = MINE.find((id) => id === r.sheet), voiceAt = useRef<number | null>(null);
  const waits = !!mine || (!!r.sheet && WRITING.has(r.sheet));
  // Gone on somewhere else (a window opened or closed, the page sent to another place): the voice isn't owed any more.
  useKitEvent("jump", () => { voiceAt.current = null; });
  useEffect(() => { voiceAt.current = null; }, [r.window]);
  useEffect(() => {
    const voice = api?.narrator;
    if (!voice) return;
    if (waits) { if (voice.state().playing) { voiceAt.current = voice.at()?.[0] ?? 0; voice.pause(); } }
    else if (voiceAt.current !== null) { const at = voiceAt.current; voiceAt.current = null; if (!voice.state().playing) { r.emit("carryOn", {}); voice.playAt(at); } }
  }, [api, waits]);
  /** They are off to something else: neither the voice nor what moved by itself is to go on. */
  const drop = () => { voiceAt.current = null; r.emit("rest", "forget"); };

  if (!api || !asked || !mine) return null;
  const { moment } = asked, close = () => setSheet(null);
  /** Off to somewhere else in the text: any window goes too, and the voice stays where it is. */
  const goTo = ([a, b]: Place) => { drop(); close(); if (r.window) close(); api.revealRange(a, b); };
  const next = (id: Mine, draw = false) => { setAsked({ ...asked, draw }); setSheet(id); };
  /** Back to the page. The passage flashes softly, so their eyes find it again; one they went on to in the sheet is where they are now. */
  const backTo = (p: Here = moment.passage) => {
    if (r.window) return;
    if (p === moment.passage) { if (voiceAt.current === null) showPlace(api, p); }
    else if (voiceAt.current !== null) voiceAt.current = p.start;
    else api.revealRange(p.start, p.end);
  };
  switch (mine) {
    case "rescue": return <Help key={asked.n} moment={moment} onNext={next} onGo={goTo} onLeave={drop} />;
    case "explain": return <Explain key={asked.n} moment={moment} ai={ai} onLeave={backTo} />;
    case "recap":
    case "digest": return <MainPoints key={`${asked.n} ${mine}`} id={mine} moment={moment} offset={asked.offset} ai={ai} onLeave={backTo} onGo={goTo} onAway={drop} />;
    case "visual": return <Visual key={asked.n} moment={moment} ai={ai} now={asked.draw} onLeave={backTo} />;
  }
}

/** The words that were selected when the help button was pressed: on some phones the press itself lets go of them. */
function useHeld(): () => Here | null {
  const { api } = useReader(), last = useRef<{ here: Here | null; at: number }>({ here: null, at: 0 });
  useEffect(() => {
    const press = (e: PointerEvent) => { if (api && e.target instanceof Element && e.target.closest(".help-btn")) last.current = { here: selected(api), at: Date.now() }; };
    document.addEventListener("pointerdown", press, true);
    return () => document.removeEventListener("pointerdown", press, true);
  }, [api]);
  return () => (Date.now() - last.current.at < 1000 ? last.current.here : null);
}

/** “What would help?” The six answers, in the words people use for it themselves. */
function Help({ moment, onNext, onGo, onLeave }: { moment: Moment; onNext(id: Mine, draw?: boolean): void; onGo(place: Place): void; /** Nothing is to go on by itself. */ onLeave(): void }) {
  const r = useReader(), { passage, at } = moment, [bored, setBored] = useState(false), tiles = useRef<HTMLDivElement>(null), shown = useRef(bored);
  // The second step takes the place of the first one, and the keyboard has to follow.
  useEffect(() => { if (shown.current !== bored) { shown.current = bored; tiles.current?.querySelector("button")?.focus({ preventScroll: true }); } }, [bored]);
  const helped = (kind: string) => r.emit("helped", { kind });
  const leave = () => { onLeave(); r.setSheet(null); };
  /** Something another part of the reader does, from this passage on. */
  const start = (id: "check" | "sentence" | "speed" | "teach") => {
    leave();
    // Someone who is bored wants a question, not an empty field to write in.
    if (!r.run(id, id === "sentence" || id === "speed" ? { offset: passage.start } : id === "check" ? { text: "questions" } : {})) r.toast("That didn’t open. Try again in a moment.");
  };
  const takeBack = (to: WayBack | null) => {
    if (!to || !r.api) return;
    onGo(to.place);
    const more = furtherBack(r.api, to.place[0]);
    r.offer({
      id: "way-back", icon: "target", text: <span className="rescue-back">{backWords(to)}</span>, priority: 5, seconds: 45,
      actions: [{ label: "One sentence at a time", run: () => { r.run("sentence", { offset: to.place[0] }); } }, ...(more ? [{ label: "Further back", run: () => takeBack(more) }] : [])],
    });
  };
  const readToMe = () => {
    leave();
    // The tired way of reading for this visit, but from this passage, not from wherever listening would start.
    beginPreset(r, { ...moodOf("tired")!.preset, start: "page" });
    r.run("listen", { offset: passage.start });
  };
  return (
    <Sheet
      id="rescue" title={bored ? "Something interactive" : "What would help?"} className="rescue"
      lead={<span className="rescue-about">About “{passage.text.slice(0, 200)}”</span>}
      footer={bored && <button type="button" className="rx-btn is-quiet" onClick={() => setBored(false)}>Back</button>}
    >
      {bored ? (
        <div ref={tiles} className="rx-tiles rescue-tiles" key="bored">
          <Tile first icon="cards" name="Answer a few questions" note="About this part of the text." onPick={() => start("check")} />
          <Tile icon="line" name="One sentence at a time" note="Just one sentence on the screen." onPick={() => start("sentence")} />
          <Tile icon="gauge" name="Speed reading" note="A few words at a time, at your pace." onPick={() => start("speed")} />
          {r.can("teach") && <Tile icon="person" name="Explain it back" note="Say it in your own words." onPick={() => start("teach")} />}
        </div>
      ) : (
        <div ref={tiles} className="rx-tiles rescue-tiles" key="six">
          <Tile first icon="target" name="I lost focus" note="Take me back to where I understood." onPick={() => { helped("focus"); takeBack(wayBack(r, at)); }} />
          <Tile icon="bulb" name="I’m confused" note="Simplify this passage." onPick={() => { helped("confused"); onNext("explain"); }} />
          <Tile icon="zap" name="I’m bored" note="Switch to something interactive." onPick={() => { helped("bored"); setBored(true); }} />
          <Tile icon="headphones" name="I’m tired" note="Read it to me." onPick={() => { helped("tired"); readToMe(); }} />
          <Tile icon="history" name="I forgot" note="The story so far." onPick={() => { helped("forgot"); onNext("recap"); }} />
          {r.can("learning") && <Tile icon="target" name="Reading guide" note="Goals, coaching, action plan and report." onPick={() => r.run("learning")} />}
          {r.can("hermes") && r.settings.ai.share !== "passage" && (
            <Tile icon="sparkles" name="Hermes" note="What should I remember or try?" onPick={() => r.run("hermes", { offset: passage.start, end: passage.end })} />
          )}
          <Tile icon="image" name="I can’t picture this" note="Draw it for me." onPick={() => { helped("picture"); onNext("visual", true); }} />
        </div>
      )}
    </Sheet>
  );
}
