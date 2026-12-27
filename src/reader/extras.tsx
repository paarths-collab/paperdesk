// Everything around the text that isn't the page itself: ways to read, listening, help, short sessions, questions,
// what happens after highlighting. Each part has its own folder and works through commands (reader.tsx), so any of
// them can be left out without the others noticing. Both looks (Studio and Pocket) show the same parts.
import { lazy, Suspense, useEffect } from "react";
import { findPreset, visitFor, type Started } from "../lib/presets";
import type { CommandId } from "../lib/commands";
import type { Preset, ReadingModes, StartView } from "../lib/types";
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
import { LearningGuide } from "./guide/LearningGuide";
import { Check } from "./check/Check";
import { Digest } from "./digest/Digest";
import { ReaderActions } from "./actions/ReaderActions";
import { VoiceNote } from "./voiceNote/VoiceNote";
import { Language } from "./language/Language";
import { People } from "./people/People";
import { Podcast } from "./podcast/Podcast";
import { Talk } from "./talk/Talk";
import { SavedActions } from "./ask/SavedActions";
import { LetterPictures } from "./letter/LetterPictures";
import { Original } from "./pages/Original";
import { Turning } from "./pages/Turn";
import { Rolling } from "./pages/Rolling";
import { Footnotes } from "./notes/Footnotes";
import { Pictures } from "./images/Pictures";

// Only for items whose pages are pictures, and then it brings the whole reading of PDFs with it.
const ScanPages = lazy(() => import("../ui/ocr/ScanPages").then((m) => ({ default: m.ScanPages })));
function Scans() {
  const { doc } = useReader();
  return doc.extractor === "pdf-scan" || doc.extractor === "photos" ? <Suspense fallback={null}><ScanPages /></Suspense> : null;
}
import { Audiobook } from "./audiobook/Audiobook";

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
      <LearningGuide />
      <Check />
      <Digest />
      <ReaderActions />
      <VoiceNote />
      <Language />
      <People />
      <Podcast />
      <Talk />
      <SavedActions />
      <LetterPictures />
      <Original />
      <Turning />
      <Rolling />
      <Footnotes />
      <Pictures />
      <Scans />
      <Audiobook />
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
const inFocus = () => document.documentElement.dataset.focus === "on";
/** Ends what a mood began, as far as it is still as the mood left it. `next`: what the mood after it wants too, which stays. */
export function endStarted(r: Reader, was: Started = {}, next: Started = {}): void {
  r.emit("moodOver", {});
  if (was.voice && !next.voice && r.api?.narrator.state().active) r.api.narrator.stop();
  if (was.panel && !next.panel && r.panel.open && r.panel.tab === was.panel) r.panel.close();
  if (was.focus && !next.focus && inFocus()) r.run("focus");
}
/** How the person reads, for the next mood to start from: as before the one that is on, with what they changed by hand
 *  while it was. What only that mood brought stays behind. */
function ownModes({ visit, settings }: Reader): ReadingModes {
  const now = settings.modes;
  if (!visit?.own) return now;
  const had = visitFor(visit.preset, visit.own).patch.modes!;
  const changed = (Object.keys(now) as (keyof ReadingModes)[]).filter((k) => now[k] !== had[k]);
  return { ...visit.own, ...Object.fromEntries(changed.map((k) => [k, now[k]])) };
}
/** Uses a preset for this visit: its modes, then what it starts with. */
export function beginPreset(r: Reader, p: Preset): void {
  const own = ownModes(r);
  // On a phone the panel would cover the text. "Focused" clears the page instead: the notes are a button there.
  const phone = r.size === "phone", panel = phone ? "" : p.panel, first = FIRST[p.start];
  const was = r.visit?.started ?? {}, want: Started = { panel, voice: first === "listen", focus: phone && p.id === "focused" };
  // What the person had open or running already is theirs, and stays theirs.
  const started: Started = {
    panel: panel && (was.panel || !r.panel.open) ? panel : "",
    voice: want.voice && (was.voice || !r.narr?.active),
    focus: want.focus && (was.focus || !inFocus()),
  };
  r.setVisit({ ...visitFor(p, own), started });
  endStarted(r, was, want);
  if (panel) r.panel.openPanel(panel, true);
  // What is on already stays on: "listen" also pauses, and a window can close itself.
  if (first && r.window !== first && !(first === "listen" && r.narr?.playing)) r.run(first);
  if (want.focus && !inFocus()) r.run("focus");
  if (p.minutes) r.run("session", { minutes: p.minutes, mood: true });
  // Nothing on the page shows that questions will come, and a phone has no panel to say it.
  if (phone && p.id === "studying") r.toast("A question comes after each longer section.");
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
