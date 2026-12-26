// Two people talking about the text (command "podcast"): made once by the AI, kept with the item, and played here. The
// same folder gives ordinary reading aloud its paid voice, and takes "Play all" on to the next item.
import { useEffect, useMemo, useRef, useState } from "react";
import { twoVoices, type Pair } from "../../lib/audio";
import { RATES } from "../../lib/reading";
import { AiBy } from "../../ui/AiTask";
import { useAiHelp } from "../aiHelp";
import { InDock } from "../dock";
import { useCommand, useReader } from "../reader";
import { Seg, Sheet } from "../sheet";
import { Icon } from "../shared";
import { makeAwake, makeButtons } from "../listen/device";
import { guessLang } from "../listen/language";
import { rateSaid } from "../listen/say";
import { voicesFor } from "../listen/voices";
import { join, take, type Sound } from "../sounding";
import { useNaturalVoice, useMaySpeak } from "./natural";
import { useService } from "../../lib/service";
import { PaidToggle } from "./PaidToggle";
import { deviceVoice, makeLinePlayer, paidVoice, type LinePlayer, type PlayState } from "./player";
import { useQueue } from "./queue";
import { choicesFor, keptTalks, makeTalk, passageOf, planFor, roomFor, type Choice, type Minutes, type Talk, type What } from "./script";
import "./podcast.css";

const SPEAKER = { A: "First voice", B: "Second voice" } as const;
const titleOf = (t: Talk) => `${t.section || t.title}, about ${t.minutes} min`;

export function Podcast() {
  const r = useReader(), { api, doc, settings } = r;
  const [talk, setTalk] = useState<Talk | null>(null);
  const [state, setState] = useState<PlayState | null>(null);
  const player = useRef<LinePlayer | null>(null);
  const sound = useRef<Sound | null>(null);
  const paid = useMaySpeak() && !!settings.paidVoice;
  useNaturalVoice();

  const lang = useMemo(() => (talk ? guessLang(talk.lines.map((l) => l.text).join(" ")) || api?.narrator.lang() || "" : ""), [talk, api]);
  const picked = useRef(settings.voice.name);
  picked.current = settings.voice.name;
  const pair = (): Pair => twoVoices(voicesFor(window.speechSynthesis?.getVoices() ?? [], lang || "en", navigator.language), picked.current);
  const voice = () => (paid ? paidVoice(doc.id) : deviceVoice(pair, window.speechSynthesis, lang));

  const queue = useQueue((how) => {
    if (how !== "talk") { r.run("listen"); return; }
    void keptTalks(doc.id).then(([first]) => { if (first) open(first, true); else r.run("listen"); });
  });
  const latest = useRef(queue);
  latest.current = queue;
  const opening = useRef<{ talk: Talk; play: boolean } | null>(null);

  /** Puts a talk in the player. */
  function open(t: Talk, play: boolean) {
    opening.current = { talk: t, play };
    setTalk(t);
  }
  useEffect(() => {
    if (!talk) return;
    const p = makeLinePlayer(talk.lines, voice(), settings.voice.rate, {
      change: setState,
      ended: () => latest.current.ended(),
      failed: (why) => r.toast(why),
    });
    player.current = p;
    setState(p.state());
    const mine: Sound = {
      playing: () => p.state().playing,
      pause: () => p.pause(),
      resume: () => { if (player.current === p) play(); },
      stopAfter: (minutes) => p.stopAfter(minutes ?? 0),
      outdone: () => { if (p.state().stopAfter) p.stopAfter(0); },
      skip: (by) => p.skip(by),
    };
    sound.current = mine;
    const leave = api ? join(api, mine) : undefined;
    if (opening.current?.talk === talk && opening.current.play) play(0);
    opening.current = null;
    return () => { leave?.(); p.close(); player.current = null; sound.current = null; setState(null); };
  }, [talk]);
  // Switching the paid voice on or off changes who says the next line.
  const was = useRef(paid);
  useEffect(() => { if (was.current !== paid) { was.current = paid; player.current?.setVoice(voice()); } }, [paid]);

  const playing = !!state?.playing;
  /** Starts it, with everything else quiet. */
  function play(from?: number) {
    if (api && sound.current) take(api, sound.current);
    player.current?.play(from);
  }
  const toggle = () => (player.current?.state().playing ? player.current.pause() : play());
  const speed = (by: 1 | -1) => {
    const p = player.current;
    if (!p?.state().playing) return false;
    const now = p.state().rate, to = by > 0 ? RATES.find((x) => x > now + 0.01) : RATES.findLast((x) => x < now - 0.01);
    if (to === undefined) return;
    pace(to);
  };
  function pace(rate: number) {
    const p = player.current;
    if (!p) return;
    p.setRate(rate);
    // A browser's voice can't change its speed in the middle of a sentence.
    if (!paid && p.state().playing) p.jump(0);
    r.onSettings({ voice: { ...settings.voice, rate } });
  }
  useCommand("faster", () => speed(1));
  useCommand("slower", () => speed(-1));
  useCommand("next", () => { if (!player.current?.state().playing) return false; player.current.skip(1); });
  useCommand("previous", () => { if (!player.current?.state().playing) return false; player.current.skip(-1); });
  useCommand("podcast", () => { if (!api) return false; r.setSheet("podcast"); });

  // The buttons on headphones and the lock screen, and a screen that stays on while it talks.
  const awake = useRef<ReturnType<typeof makeAwake> | null>(null);
  useEffect(() => { awake.current = makeAwake(); return () => awake.current?.stop(); }, []);
  useEffect(() => { awake.current?.want(playing); }, [playing]);
  const buttons = useRef<ReturnType<typeof makeButtons>>(null);
  useEffect(() => {
    if (!talk) return;
    const b = (buttons.current = makeButtons());
    return () => { b?.stop(); buttons.current = null; };
  }, [talk]);
  useEffect(() => {
    const b = buttons.current;
    if (!b || !talk) return;
    b.set(playing ? "playing" : "paused", talk.title, doc.title);
    b.does({
      play: () => play(), pause: () => player.current?.pause(), stop: () => setTalk(null),
      nexttrack: () => player.current?.skip(1), previoustrack: () => player.current?.skip(-1),
      seekforward: () => player.current?.jump(15), seekbackward: () => player.current?.jump(-15),
    });
  }, [talk, playing]);

  const line = talk && state ? talk.lines[state.index] : null;
  return (
    <>
      <Sheet id="podcast" title="Two people talk about it">
        <Body talk={talk} state={state} open={open} play={play} pace={pace} stopAfter={(m) => player.current?.stopAfter(m)} close={() => setTalk(null)} pause={() => player.current?.pause()}
          silent={!paid && !!talk && !pair().voices} />
      </Sheet>
      {talk && line && state && !r.sheet && (
        <InDock place="voice">
          <div className="pc-bar" role="group" aria-label="Conversation" data-playing={state.playing || undefined}>
            <button type="button" className="pc-words" onClick={() => r.setSheet("podcast")} title="Show all lines">
              <b data-who={line.who}>{SPEAKER[line.who]}</b><span>{line.text}</span>
            </button>
            <div className="pc-buttons">
              <button type="button" aria-label="Line before" onClick={() => player.current?.skip(-1)}><Icon name="sentence-back" /></button>
              <button type="button" aria-label="Back 15 seconds" onClick={() => player.current?.jump(-15)}>−15</button>
              <button type="button" className="pc-play" aria-label={state.playing ? "Pause" : "Play"} onClick={toggle}><Icon name={state.playing ? "pause" : "play"} /></button>
              <button type="button" aria-label="On 15 seconds" onClick={() => player.current?.jump(15)}>+15</button>
              <button type="button" aria-label="Next line" onClick={() => player.current?.skip(1)}><Icon name="sentence-on" /></button>
              <button type="button" className="pc-x" aria-label="Close the conversation" onClick={() => setTalk(null)}><Icon name="x" /></button>
            </div>
          </div>
        </InDock>
      )}
      {queue.bar}
    </>
  );
}

interface BodyProps {
  talk: Talk | null;
  state: PlayState | null;
  silent: boolean;
  open(t: Talk, play: boolean): void;
  play(from?: number): void;
  pace(rate: number): void;
  stopAfter(minutes: number): void;
  close(): void;
  pause(): void;
}

function Body({ talk, state, silent, open, play, pace, stopAfter, close, pause }: BodyProps) {
  const r = useReader(), { doc, api } = r;
  const [kept, setKept] = useState<Talk[]>([]);
  useEffect(() => { void keptTalks(doc.id).then(setKept); }, [doc.id, talk]);
  const current = useRef<HTMLLIElement>(null);
  useEffect(() => { current.current?.scrollIntoView?.({ block: "nearest" }); }, [state?.index]);

  if (!talk || !state) {
    return (
      <>
        {kept.length > 0 && (
          <div className="pc-kept">
            <h3>Made before</h3>
            {kept.map((t) => <button key={t.key} type="button" className="rx-btn" onClick={() => open(t, true)}><Icon name="play" />{titleOf(t)}</button>)}
          </div>
        )}
        <Make onMade={(t) => open(t, false)} />
      </>
    );
  }
  const show = (i: number) => {
    const place = passageOf(r, talk.lines[i]);
    if (!place) return;
    r.setSheet(null);
    api?.leave();
    api?.revealRange(...place);
  };
  return (
    <>
      <p className="pc-label">Written by AI from {talk.from}.</p>
      {talk.note && <p className="rx-note" role="status">{talk.note}</p>}
      {silent && <p className="rx-note" role="status">This device has no voice for this language, so the words move on by themselves.</p>}
      <ol className="pc-lines">
        {talk.lines.map((l, i) => (
          <li key={i} ref={i === state.index ? current : undefined} data-who={l.who} aria-current={i === state.index || undefined}>
            <button type="button" onClick={() => play(i)}><b>{SPEAKER[l.who]}</b><span>{l.text}</span></button>
            {i === state.index && passageOf(r, l) && <button type="button" className="rx-btn is-quiet" onClick={() => show(i)}>Show in the text</button>}
          </li>
        ))}
      </ol>
      <div className="pc-set">
        <button type="button" className="rx-btn is-main" data-first onClick={() => (state.playing ? pause() : play())}>{state.playing ? "Pause" : "Play"}</button>
        <label>Speed
          <select className="rx-field ln-short" value={state.rate} onChange={(e) => pace(+e.target.value)}>
            {RATES.map((x) => <option key={x} value={x}>{rateSaid(x)}</option>)}
          </select>
        </label>
        <label>Stop after
          <select className="rx-field ln-short" value={state.stopAfter} onChange={(e) => stopAfter(+e.target.value)}>
            <option value={0}>Off</option>
            {[5, 15, 30].map((m) => <option key={m} value={m}>{m} minutes</option>)}
          </select>
        </label>
      </div>
      <PaidToggle />
      <AiBy by={talk.by} />
      <button type="button" className="rx-btn is-quiet" onClick={close}>Make another</button>
    </>
  );
}

function Make({ onMade }: { onMade(t: Talk): void }) {
  const r = useReader(), help = useAiHelp();
  const choices: Choice[] = useMemo(() => choicesFor(r), []);
  const [what, setWhat] = useState<What>(choices[0]?.what ?? "all");
  const [minutes, setMinutes] = useState<Minutes>(3);
  const [busy, setBusy] = useState<{ i: number; n: number } | null>(null);
  const [error, setError] = useState("");
  const stop = useRef<AbortController | null>(null);
  const room = roomFor(help.share, useService().contextChars);
  useEffect(() => () => stop.current?.abort(), []);
  const choice = choices.find((c) => c.what === what) ?? choices[0];
  const listen = <button type="button" className="rx-btn" onClick={() => { r.setSheet(null); r.run("listen"); }}><Icon name="headphones" />Listen to it read aloud</button>;
  if (!help.ready || !help.mayReadAlong) {
    return (
      <>
        <p className="rx-note">{help.ready ? "Your settings send only words you select, so a conversation can’t be made." : help.why}{help.away && <> <a href={help.away}>Change this</a></>}</p>
        {listen}
      </>
    );
  }
  if (!choice) return <p className="rx-note">There are no words to talk about yet.</p>;
  const { from } = planFor(choice, minutes, room);
  async function make() {
    const control = (stop.current = new AbortController());
    setError("");
    setBusy({ i: 1, n: 1 });
    try {
      const talk = await makeTalk(r.doc.id, choice, minutes, (text) => help.context({ text }), control.signal, (i, n) => setBusy({ i, n }), room);
      if (!control.signal.aborted) onMade(talk);
    } catch (e) {
      if (!control.signal.aborted) setError(e instanceof Error ? e.message : "It couldn’t be made. Try again.");
    } finally {
      if (stop.current === control) setBusy(null);
    }
  }
  return (
    <div className="pc-make">
      <p>Two voices talk through the main ideas. Made once, then kept with this item.</p>
      {choices.length > 1 && <Seg name="What to talk about" value={choice.what} options={choices.map((c) => [c.what, c.name] as const)} onPick={setWhat} />}
      <Seg name="How long" value={minutes} options={[[3, "3 min"], [6, "6 min"], [10, "10 min"]] as const} onPick={setMinutes} />
      {from !== choice.from && <p className="rx-note">It’s too long to send all of it, so this will be made from {from}.</p>}
      <PaidToggle />
      {error && <p className="rx-note" role="alert">{error}</p>}
      {busy ? (
        <div className="pc-busy" role="status">
          <span>{busy.n > 1 ? `Writing part ${busy.i} of ${busy.n}…` : "Writing…"}</span>
          <button type="button" className="rx-btn" onClick={() => { stop.current?.abort(); setBusy(null); }}>Cancel</button>
        </div>
      ) : <button type="button" className="rx-btn is-main" data-first onClick={() => void make()}><Icon name="podcast" />Make it</button>}
      {listen}
    </div>
  );
}
