// Everything around the text that isn't the page itself: ways to read, listening, help, short sessions, questions,
// what happens after highlighting. Each part has its own folder and works through commands (reader.tsx), so any of
// them can be left out without the others noticing. Both looks (Studio and Pocket) show the same parts.
import { useEffect } from "react";
import { findPreset, visitFor } from "../lib/presets";
import type { CommandId } from "../lib/commands";
import type { Preset, StartView } from "../lib/types";
import { useReader, type Reader } from "./reader";
import { Dock } from "./dock";
import { Icon } from "./shared";
import { Modes } from "./modes/Modes";
import { FullScreen } from "./full/FullScreen";
import { Ways } from "./ways/Ways";
import { Navigation } from "./nav/Navigation";
import { Listening } from "./listen/Listening";
import { AfterHighlight } from "./after/AfterHighlight";
import { Rescue } from "./rescue/Rescue";
import { Sitting } from "./session/Sitting";
import { Check } from "./check/Check";
import { Digest } from "./digest/Digest";
import { ReaderActions } from "./actions/ReaderActions";
import { VoiceNote } from "./voiceNote/VoiceNote";

export function Extras() {
  return (
    <Dock>
      <Modes />
      <FullScreen />
      <Ways />
      <Navigation />
      <Listening />
      <AfterHighlight />
      <Rescue />
      <Sitting />
      <Check />
      <Digest />
      <ReaderActions />
      <VoiceNote />
      <OnOpen />
      {/* Focus mode hides the bars, but help stays in reach. */}
      <HelpButton className="focus-help" />
    </Dock>
  );
}

/** Reading help: always on screen, in both looks and in focus mode. */
export function HelpButton({ className = "", label = false }: { className?: string; label?: boolean }) {
  const { run, sheet } = useReader();
  return (
    <button type="button" className={`help-btn ${className}`} title="Reading help (R)" aria-label="Reading help" aria-haspopup="dialog" aria-expanded={sheet === "rescue"} onClick={() => run("rescue")}>
      <Icon name="help" />{label && <span className="rl">Help</span>}
    </button>
  );
}

/** What a preset starts with, as a command. */
export const FIRST: Record<StartView, CommandId | null> = { page: null, sentence: "sentence", speed: "speed", listen: "listen", recall: "check" };
/** Uses a preset for this visit: its modes, then what it starts with. */
export function beginPreset(r: Reader, p: Preset): void {
  r.setVisit(visitFor(p, r.settings.modes));
  // On a phone the panel would cover the text.
  if (p.panel && r.size !== "phone") r.panel.openPanel(p.panel, true);
  const first = FIRST[p.start];
  // What is on already stays on: "listen" also pauses, and a window can close itself.
  if (first && r.window !== first && !(first === "listen" && r.narr?.playing)) r.run(first);
  if (p.minutes) r.run("session", { minutes: p.minutes });
}

/** Does what the link asked for, once the text is on the page. */
function OnOpen() {
  const r = useReader();
  const { api, start } = r;
  useEffect(() => {
    if (!api || !start || start.done) return;
    let live = true;
    void (async () => {
      const preset = start.preset ? await findPreset(start.preset).catch(() => undefined) : undefined;
      if (!live) return;
      // Followed once, not again when the view is built anew: what they have ended since stays ended.
      start.done = true;
      if (preset) beginPreset(r, preset);
      // A link about one highlight ("Explain" in the list of highlights) means its words.
      const at = start.h ? api.get(start.h)?._pos : undefined;
      if (start.do) r.run(start.do, at ? { offset: at[0], end: at[1] } : undefined);
    })();
    return () => { live = false; };
  }, [api, start?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
