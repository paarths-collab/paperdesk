// The buttons for listening: a player above the bar on phones, a few buttons in the strip on bigger screens, and the
// same few at the bottom where the strip has no room for them. Everything else about the voice is behind the time and
// the speed.
import { useReader } from "../reader";
import { TalkButton } from "../talk/TalkButton";
import { Icon } from "../shared";
import { rateSaid, timeSaid } from "./say";
import "./listen.css";

/** Back a sentence, or on. */
function Step({ by }: { by: 1 | -1 }) {
  const { api } = useReader(), name = by < 0 ? "Back a sentence" : "On a sentence";
  return <button type="button" aria-label={name} title={name} onClick={() => api?.narrator.skip(by)}><Icon name={by < 0 ? "sentence-back" : "sentence-on"} /></button>;
}

/** The one button: listen, pause, go on. */
function Play() {
  const { narr, run } = useReader(), name = !narr?.active ? "Listen" : narr.playing ? "Pause" : "Go on listening";
  return (
    <button type="button" className="ln-play" data-listen aria-label={name} title={`${name} (L)`} onClick={() => run("listen")}>
      <Icon name={!narr?.active ? "headphones" : narr.playing ? "pause" : "play"} />{!narr?.active && <span>Listen</span>}
    </button>
  );
}

/** The time left and the speed, which lead to the voice sheet. */
function About() {
  const { narr, sheet, setSheet } = useReader();
  if (!narr) return null;
  const time = timeSaid(narr), rate = rateSaid(narr.rate), silent = narr.silent ? "No voice" : "";
  return (
    <button type="button" className="ln-about" aria-haspopup="dialog" aria-expanded={sheet === "voices"} aria-label={`${[time, rate, silent].filter(Boolean).join(", ")}. Voice and speed`} title="Voice and speed" onClick={() => setSheet("voices")}>
      <span>{time}</span> <span><b>{rate}</b>{silent && ` · ${silent}`}</span>
    </button>
  );
}

function Stop() {
  const { api } = useReader();
  // The player goes away. For someone with a keyboard the focus is on Listen then, not nowhere.
  const stop = () => { api?.narrator.stop(); requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-listen]")?.focus({ preventScroll: true })); };
  return <button type="button" className="ln-x" aria-label="Stop listening" title="Stop listening" onClick={stop}><Icon name="x" /></button>;
}

/** On phones, above the bar with the other buttons. */
export function PhonePlayer() {
  const { narr } = useReader();
  return narr?.active ? <div className="ln-phone" role="group" aria-label="Listening"><Stop /><About /><Step by={-1} /><Play /><Step by={1} /><TalkButton /></div> : null;
}

/** In the strip at the top of the page: one button, and the others beside it once it was pressed. (It stays the same
 *  button then, so it keeps the focus and the next press pauses.) */
export function StripPlayer() {
  const { narr } = useReader(), on = !!narr?.active;
  return <div className={`ln-strip${on ? "" : " is-off"}`} role="group" aria-label="Listening">{on && <Step by={-1} />}<Play />{on && <Step by={1} />}{on && <About />}{on && <TalkButton />}{on && <Stop />}</div>;
}

/** At the bottom: in focus mode, which has no strip, and in small windows (listen.css). */
export function LowPlayer() {
  return <div className="rx-bar ln-low" role="group" aria-label="Listening"><Step by={-1} /><Play /><Step by={1} /><About /><TalkButton /><Stop /></div>;
}
