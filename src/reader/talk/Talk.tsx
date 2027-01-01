// "Tell it what to do" (command "talk"): a tap, a few words, done. The microphone is only on after a tap, says so
// while it is, and stops at a pause. One line then shows what was heard and done, with "Not that" to take it back.
import { useEffect, useMemo, useRef, useState } from "react";
import { COMMANDS } from "../../lib/commands";
import { useAiHold } from "../../lib/aiHold";
import { understand, type Order } from "../../lib/orders";
import { useService, voiceName } from "../../lib/service";
import { useAiHelp } from "../aiHelp";
import { InDock } from "../dock";
import { useCommand, useReader } from "../reader";
import { Icon } from "../shared";
import { soundingOf, type Sound } from "../sounding";
import { act, type Done } from "./act";
import { earsFor, HearError, type Ears, type Listening } from "./hear";
import "./talk.css";

const CONSENT = "paperdesk.talk.ok", LANG = "paperdesk.talk.lang";
/** How long the line stays once something was done. */
const STAYS_MS = 9000;
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* asked again next time */ } };

export function Talk() {
  const { doc, settings } = useReader(), service = useService(), hold = useAiHold(doc);
  const server = settings.ai.enabled && !hold && !!voiceName(service);
  const ears = useMemo(() => earsFor(server), [server]);
  return ears ? <Hearing ears={ears} to={voiceName(service)} /> : null;
}

type Line =
  | { at: "consent" }
  | { at: "listening" }
  | { at: "working" }
  | { at: "said"; heard: string; done?: Done; choices?: Order[]; why?: string }
  | { at: "confirm"; heard: string; question: string };

export function describe(order: Order): string {
  switch (order.kind) {
    case "command": return COMMANDS.find((c) => c.id === order.id)?.label ?? order.id;
    case "stop-in": return `Stop in ${order.minutes} minutes`;
    case "note": return "Add a note";
    case "define": return `Look up “${order.word}”`;
    case "ask": return "Ask the AI";
    default: return { play: "Read aloud", pause: "Pause", bigger: "Bigger text", smaller: "Smaller text", darker: "Darker", lighter: "Lighter", "time-left": "How long is left", important: "Mark as important", yes: "Yes", no: "No" }[order.kind];
  }
}

/** Speaks a short answer in the device's own voice. */
function say(text: string, lang: string) {
  const synth = window.speechSynthesis;
  if (!synth || typeof SpeechSynthesisUtterance === "undefined") return;
  const u = new SpeechSynthesisUtterance(text.slice(0, 600));
  u.lang = lang;
  synth.cancel();
  synth.speak(u);
}

function Hearing({ ears, to }: { ears: Ears; to: string }) {
  const r = useReader(), help = useAiHelp();
  const [line, setLine] = useState<Line | null>(null);
  const [lang, setLang] = useState(() => read(LANG) ?? (navigator.language?.startsWith("hi") ? "hi-IN" : navigator.language || "en-GB"));
  const hearing = useRef<Listening | null>(null), wasPlaying = useRef<Sound | null>(null), pending = useRef(""), watching = useRef(0);
  const latest = useRef(r);
  latest.current = r;
  useEffect(() => () => { hearing.current?.cancel(); clearInterval(watching.current); }, []);

  /** What was quietened for the microphone goes on, unless something else is being heard by now. */
  const resume = () => {
    const was = wasPlaying.current;
    wasPlaying.current = null;
    if (was && latest.current.api && !soundingOf(latest.current).playing()) was.resume();
  };
  const close = () => { hearing.current?.cancel(); hearing.current = null; pending.current = ""; setLine(null); resume(); };

  /** Waits for an answer to appear in a sheet, then says it. */
  function sayWhenThere(answer: () => string) {
    clearInterval(watching.current);
    let tries = 0, before = "";
    watching.current = window.setInterval(() => {
      const text = answer();
      // Said once it has stopped growing.
      if (text && text === before) { clearInterval(watching.current); say(text, "en"); }
      else if (++tries > 80) clearInterval(watching.current);
      before = text;
    }, 500);
  }

  function carryOut(order: Order, heard: string) {
    const now = latest.current;
    if (order.kind === "ask") {
      if (!help.ready) { setLine({ at: "said", heard, why: help.why }); return; }
      pending.current = order.question;
      setLine({ at: "confirm", heard, question: order.question });
      return;
    }
    if (order.kind === "yes" || order.kind === "no") {
      const question = pending.current;
      pending.current = "";
      if (order.kind === "yes" && question) { setLine(null); now.panel.ask(question); }
      else close();
      return;
    }
    pending.current = "";
    const listening = !!wasPlaying.current, done = act(now, order, listening);
    setLine({ at: "said", heard, done });
    if (done.hold) wasPlaying.current = null;
    if (listening && done.aloud) say(done.aloud, "en");
    else if (listening && done.answer) sayWhenThere(done.answer);
    else if (!done.hold) setTimeout(resume, 0);
  }

  async function listen() {
    const now = latest.current;
    if (now.api) {
      const sound = soundingOf(now);
      if (sound.playing()) wasPlaying.current = sound;
      sound.pause();
    }
    window.speechSynthesis?.cancel();
    clearInterval(watching.current);
    setLine({ at: "listening" });
    const mine = (hearing.current = ears.listen(lang));
    try {
      const heard = await mine.heard;
      if (hearing.current !== mine) return;
      hearing.current = null;
      if (!heard) { setLine({ at: "said", heard: "", why: "Nothing was heard." }); resume(); return; }
      const got = understand(heard);
      if (got.order) carryOut(got.order, heard);
      else setLine({ at: "said", heard, choices: got.near, why: got.near.length ? "" : "That isn’t something it can do." });
    } catch (e) {
      if (hearing.current !== mine) return;
      hearing.current = null;
      setLine({ at: "said", heard: "", why: e instanceof HearError ? e.message : "That couldn’t be heard. Try again." });
      resume();
    }
  }

  function tap() {
    if (!latest.current.api) return false;
    if (hearing.current) { setLine({ at: "working" }); hearing.current.finish(); return; }
    if (read(CONSENT) !== ears.kind) { setLine({ at: "consent" }); return; }
    void listen();
  }
  useCommand("talk", tap);

  const closing = useRef(close);
  closing.current = close;
  const open = !!line;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closing.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (line?.at !== "said") return;
    const t = setTimeout(() => { setLine(null); resume(); }, STAYS_MS);
    return () => clearTimeout(t);
  }, [line]);

  if (!line) return null;
  const notThat = () => {
    if (line.at !== "said") return;
    line.done?.undo?.();
    window.speechSynthesis?.cancel();
    clearInterval(watching.current);
    const others: Order[] = [{ kind: "command", id: "next" }, { kind: "command", id: "previous" }, { kind: "play" }, { kind: "command", id: "bookmark" }, { kind: "command", id: "explain" }];
    setLine({ at: "said", heard: line.heard, choices: [...others, { kind: "ask", question: line.heard }], why: line.done?.undo ? "Taken back. Did you mean:" : "Did you mean:" });
  };
  const other = lang.startsWith("hi") ? { tag: "en-IN", name: "English" } : { tag: "hi-IN", name: "हिन्दी" };
  return (
    <InDock place="voice">
      <div className="tk" role="group" aria-label="Tell it what to do">
        <div className="tk-words" role="status">
          {line.at === "consent" && <p>{ears.kind === "browser"
            ? "Your browser turns what you say into words. It may send the sound to its maker to do that: Chrome sends it to Google."
            : `What you say is recorded and sent through Paperdesk’s server to ${to} to be written down. The recording isn’t kept.`}</p>}
          {line.at === "listening" && <p className="tk-on"><span className="tk-dot" aria-hidden="true" />Listening… say what to do</p>}
          {line.at === "working" && <p>Working out what you said…</p>}
          {line.at === "said" && <p>{line.heard && <>Heard “{line.heard}”</>}{line.done && <> → {line.done.said}</>}{line.why && <> {line.why}</>}{line.choices?.length && !line.why ? " Did you mean:" : ""}</p>}
          {line.at === "confirm" && <p>Ask the AI “{line.question}”? Press Send, or tap the microphone and say yes.</p>}
        </div>
        <div className="tk-acts">
          {line.at === "consent" && <button type="button" className="is-main" onClick={() => { write(CONSENT, ears.kind); void listen(); }}>OK, listen</button>}
          {line.at === "confirm" && <button type="button" className="is-main" onClick={() => { pending.current = ""; setLine(null); r.panel.ask(line.question); }}>Send</button>}
          {line.at === "said" && line.choices?.map((o) => <button key={describe(o)} type="button" onClick={() => carryOut(o, line.heard)}>{describe(o)}</button>)}
          {line.at === "said" && line.done && <button type="button" onClick={notThat}>Not that</button>}
          {ears.kind === "browser" && line.at !== "listening" && line.at !== "working" && <button type="button" lang={other.tag} onClick={() => { setLang(other.tag); write(LANG, other.tag); }}>{other.name}</button>}
          <button type="button" aria-label={line.at === "listening" ? "Stop listening to me" : "Speak"} className={line.at === "listening" ? "is-main" : ""} disabled={line.at === "consent" || line.at === "working"} onClick={() => void tap()}><Icon name="mic" /></button>
          <button type="button" aria-label="Close" onClick={close}><Icon name="x" /></button>
        </div>
      </div>
    </InDock>
  );
}
