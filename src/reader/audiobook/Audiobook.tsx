// A recorded narrator for the reading voice: the book's own, or one that was added. The player, the marking and the
// place are the voice's (listen/); here the recording is put in the narrator's mouth, and told which sentence one
// hears when it has drifted. What needs more than a little code is loaded when it is first wanted.
import { useCallback, useEffect, useRef, useState } from "react";
import { useLive } from "../../lib/useLive";
import { InDock } from "../dock";
import type { KitApi } from "../kit";
import { markFor } from "../listen/VoiceSheet";
import { useReader, type Reader } from "../reader";
import { Icon } from "../shared";
import { unitsOf } from "../units";
import { setActive } from "./active";
import { chaptersOf } from "./chapters";
import { loadSet, loadSpans, soundHere, soundOf, type AudioSet, type Span } from "./store";
import type { Recorded } from "./voice";
import "./audiobook.css";

/** What is marked while it reads: not sure of the sentence, then only its paragraph. */
function markAs(api: KitApi, { settings }: Reader, sure: boolean): void {
  const mark = markFor(settings.voice.mark, false);
  api.narrator.setMarks({ word: sure ? mark === "word" : mark !== "none", sentence: sure && mark !== "none" && settings.modes.guide === "off" });
}
const pageOf = (api: KitApi) => ({ lang: api.narrator.lang(), blocks: api.narrator.blocks, offsetOf: api.offsetOf });

export function Audiobook() {
  const r = useReader(), { api, doc } = r;
  const set = useLive(() => loadSet(doc.id).catch(() => null), [doc.id], null);
  const here = useLive(async () => (set ? soundHere(doc.id, set).catch(() => false) : false), [doc.id, set?.stamp, set?.from], false);
  const [finding, setFinding] = useState<number | null>(null), [picking, setPicking] = useState<number | null>(null);
  const voice = useRef<Recorded | null>(null), latest = useRef({ r, set });
  latest.current = { r, set };

  // A book that brings its own narration is found out the first time it is opened.
  useEffect(() => {
    if (!api || doc.extractor !== "epub") return;
    void loadSet(doc.id).then(async (had) => { if (!had) await (await import("./add")).bookNarration(doc, api.text); }).catch(() => {});
  }, [api, doc.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = useCallback(() => {
    const n = latest.current.r.api!.narrator, sentence = n.state().sentence;
    latest.current.r.setSheet(null);
    if (sentence) setPicking(sentence[0]);
  }, []);

  const on = !!set && !set.off && here, stamp = set?.stamp;
  useEffect(() => {
    if (!api || !on) return;
    let gone = false, made: Recorded | null = null, bookSpans: Span[] | null = null;
    const failed = new Map<string, string>(), now = () => latest.current.set!;
    let chapters: ReturnType<typeof chaptersOf> | null = null;
    void import("./voice").then(async ({ makeRecorded, deviceSay }) => {
      const timeline = now().from === "own" ? await import("./timeline") : null, { cueFor } = await import("./find");
      if (gone) return;
      const voiceName = () => latest.current.r.settings.voice.name ?? "";
      made = voice.current = makeRecorded({
        playing: () => api.narrator.state().playing,
        file: (i) => soundOf(doc.id, now(), i),
        toast: (msg) => latest.current.r.toast(msg),
        say: (text, rate, done) => deviceSay(api.narrator.lang(), voiceName())(text, rate, done),
        sure: (yes) => markAs(api, latest.current.r, yes),
        async cue() {
          const place = api.narrator.at() ?? api.narrator.state().sentence, set = now();
          if (!place) return "none";
          let spans: Span[];
          if (!timeline) spans = bookSpans ??= (await loadSpans(doc.id, "book"))?.spans ?? [];
          else {
            const part = timeline.partsOf(set, chapters ??= chaptersOf(api.root)).find((p) => place[0] >= p.start && place[0] < p.end);
            if (!part) return "none";
            const why = failed.get(part.key);
            if (why) return { why };
            try {
              spans = await timeline.spansFor({ docId: doc.id, set, part, page: pageOf(api), progress: (s) => !gone && setFinding(s) });
            } catch (e) {
              failed.set(part.key, (e as Error).message);
              return { why: (e as Error).message };
            } finally { if (!gone) setFinding(null); }
          }
          return cueFor(spans, place[0], place[1]) ?? "none";
        },
      });
      api.narrator.setPaid(made);
      // The book's own narration says exactly where it is, so there is nothing to put right.
      setActive({ pick: timeline ? pick : null });
    });
    return () => {
      gone = true;
      if (!made) return;
      made.dispose();
      voice.current = null;
      api.narrator.setPaid(null);
      markAs(api, latest.current.r, true);
      setActive(null);
      setFinding(null);
    };
  }, [api, doc.id, on, stamp, pick]);

  // The mark in the text shows which sentence is about to be chosen.
  useEffect(() => {
    if (!api || picking === null) return;
    const units = unitsOf(api), place = units.at(picking, "sentence");
    if (place) { api.setFinds([place], 0); api.revealRange(...place); }
    return () => api.setFinds([]);
  }, [api, picking]);

  async function chosen(offset: number) {
    const set = latest.current.set, at = voice.current?.now();
    setPicking(null);
    if (!api || !set) return;
    if (!at) { r.toast("Play the recording first, then tap the sentence you hear"); return; }
    const timeline = await import("./timeline"), part = timeline.partsOf(set, chaptersOf(api.root)).find((p) => offset >= p.start && offset < p.end);
    api.narrator.pause();
    setFinding(0);
    try {
      // A moment back: a finger is slower than an ear.
      const done = part && (await timeline.fix({ docId: doc.id, set, part, page: pageOf(api), progress: setFinding }, offset, at.file, at.time - 0.3));
      if (!done) r.toast("That sentence is in another part of the recording");
      else api.narrator.playAt(done.start);
    } catch (e) { r.toast((e as Error).message, true); }
    setFinding(null);
  }
  const choose = useRef(chosen);
  choose.current = chosen;

  const asking = picking !== null;
  useEffect(() => {
    if (!api || !asking) return;
    const tap = (e: MouseEvent) => {
      const offset = api.textAt(e.clientX, e.clientY);
      e.preventDefault(); e.stopPropagation();
      if (offset >= 0) void choose.current(offset);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setPicking(null); } };
    api.root.addEventListener("click", tap, true);
    document.addEventListener("keydown", key, true);
    return () => { api.root.removeEventListener("click", tap, true); document.removeEventListener("keydown", key, true); };
  }, [api, asking]);

  const move = (by: 1 | -1) => setPicking((at) => (at === null || !api ? at : unitsOf(api).step(at, by, "sentence")?.[0] ?? at));
  return (
    <>
      {finding !== null && <InDock place="visit"><div className="rx-bar ab-bar" role="status"><span>Finding your place in the recording… <span aria-hidden="true">{Math.round(finding * 100)}%</span></span></div></InDock>}
      {picking !== null && (
        <InDock place="visit">
          <div className="rx-bar ab-bar" role="group" aria-label="Which sentence you hear">
            <span role="status">Tap the sentence you hear</span>
            <button type="button" className="ab-step" aria-label="Sentence before" onClick={() => move(-1)}><Icon name="sentence-back" /></button>
            <button type="button" className="ab-step" aria-label="Sentence after" onClick={() => move(1)}><Icon name="sentence-on" /></button>
            <button type="button" className="ab-this" onClick={() => void chosen(picking)}>This one</button>
            <button type="button" className="ab-step" aria-label="Cancel" onClick={() => setPicking(null)}><Icon name="x" /></button>
          </div>
        </InDock>
      )}
    </>
  );
}
