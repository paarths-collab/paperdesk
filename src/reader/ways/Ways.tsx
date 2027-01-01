// "Ways to read": where people find out that the page can adapt to them. How they feel comes first, then the aids on
// the page, other ways in, and comfort. JustForNow is the bar that stays while a mood or an own mix is on.
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { commandFor, pressed, type CommandId } from "../../lib/commands";
import { presetFrom } from "../../lib/presets";
import { listPresets, savePreset } from "../../lib/study";
import type { Preset } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { FIRST, beginPreset } from "../extras";
import { useCommand, useReader } from "../reader";
import { Icon } from "../shared";
import { Group, Sheet } from "../sheet";
import { AidSwitches } from "./AidSwitches";
import { Feelings } from "./Feelings";
import { holds } from "./aids";
import { rowOf, useGoTo } from "./goTo";
import { JustForNow } from "./JustForNow";
import { PresetForm, draftOf, type Draft } from "./PresetForm";
import { useVisitEnd } from "./visitEnd";
import "./ways.css";

export function Ways() {
  const r = useReader();
  useCommand("ways", () => r.setSheet(r.sheet === "ways" ? null : "ways"));
  return <>{r.sheet === "ways" && <WaysSheet />}<JustForNow /></>;
}

const WAYS: readonly { id: "sentence" | "speed" | "listen"; icon: string; name: string; about: string }[] = [
  { id: "sentence", icon: "sentence", name: "One sentence at a time", about: "Good when a full page is too much." },
  { id: "speed", icon: "zap", name: "Speed reading", about: "The words come to you, one after another." },
  { id: "listen", icon: "headphones", name: "Listen", about: "Read to you, with the words marked." },
];

/** Ways that are listed only where a part of the reader takes them on. */
const MORE: readonly { id: CommandId; icon: string; name: string; about: string }[] = [
  { id: "translate", icon: "globe", name: "Show a translation", about: "Each paragraph in another language too." },
  { id: "simpler", icon: "bulb", name: "Show it in simpler words", about: "Each paragraph said more plainly." },
  { id: "podcast", icon: "podcast", name: "Two people talk about it", about: "A short conversation to listen to." },
  { id: "talk", icon: "mic", name: "Tell it what to do", about: "Say it instead of pressing." },
];

function WaysSheet() {
  const r = useReader(), form = useId(), body = useRef<HTMLDivElement>(null);
  // The moods and switches work even when the saved ones can't be read.
  const own = useLive<Preset[]>(() => listPresets().catch(() => []), [], []);
  /** The form lies in the same sheet: for a new preset, or for one that is there. */
  const [editing, setEditing] = useState<{ preset: Preset | null; draft: Draft } | null>(null);
  const [failed, setFailed] = useState(false);
  const goTo = useGoTo(body), top = useRef(0);
  // The form starts at its top; the list comes back as it was left.
  useLayoutEffect(() => { body.current!.parentElement!.scrollTop = editing ? 0 : top.current; }, [!!editing]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The sheet goes, and so does a window under it, unless it is the one asked for. */
  const leave = (to: CommandId | null) => { r.setSheet(null); if (r.window && r.window !== to) r.setSheet(null); };
  const use = (p: Preset) => { leave(FIRST[p.start]); beginPreset(r, p); };
  const go = (id: CommandId) => {
    leave(id);
    if (r.window !== id && !r.run(id)) r.toast("That can’t be opened here.", true);
  };
  /** The settings card can lie over a window, so changes show there too. */
  const text = () => { r.setSheet(null); r.run("text"); };
  const edit = (preset: Preset | null) => {
    top.current = body.current?.parentElement?.scrollTop ?? 0;
    setFailed(false);
    setEditing({ preset, draft: draftOf(preset, r.settings, own) });
    // A phone's keyboard would hide half the form, and the name is already filled in.
    goTo(matchMedia("(pointer: coarse)").matches ? "form" : "input");
  };
  const done = (focus: string) => { setEditing(null); goTo(focus); };
  const cancel = () => done(editing?.preset ? `${rowOf(editing.preset.id)} .wy-more` : ".wy-save");
  const save = async () => {
    const { preset: old, draft } = editing!, d = { ...draft, name: draft.name.trim() };
    let saved: Preset;
    try { saved = await savePreset(old ? { id: old.id, ...d } : presetFrom(r.settings, d.name, d)); } catch { return setFailed(true); }
    if (old) { if (r.visit?.preset.id === old.id) r.setVisit({ ...r.visit, preset: saved }); return done(`${rowOf(saved.id)} .wy-more`); }
    // A new one is how the page is set now, so it is the one in use from here on.
    if (r.visit) r.setVisit({ ...r.visit, preset: saved, patch: { ...r.visit.patch, preset: saved.id } }); else r.onSettings({ preset: saved.id });
    done(`${rowOf(saved.id)} .rx-tile`);
  };
  const { keep, back } = useVisitEnd();
  /** The pressed button goes away with the visit, so the focus moves to the mood that was on. The list stays where it is. */
  const end = (how: () => unknown) => {
    void how();
    const tile = body.current?.querySelector<HTMLElement>('.rx-tile[aria-pressed="true"]') ?? body.current?.querySelector<HTMLElement>(".rx-tile");
    tile?.focus({ preventScroll: true });
  };
  /** The key that opens the sheet closes it too. In the form, Esc goes back to the list. */
  const onKey = (e: KeyboardEvent) => {
    if (editing ? e.key !== "Escape" : commandFor(pressed(e), r.settings.keys) !== "ways") return;
    e.stopPropagation();
    if (editing) cancel(); else r.setSheet(null);
  };
  const title = !editing ? "Ways to read" : editing.preset ? `Change “${editing.preset.name}”` : "Save as my own";
  return (
    <Sheet
      id="ways" at="side" className="wy-sheet" title={title}
      lead={editing ? `It holds: ${holds(editing.draft)}.` : r.visit
        ? <>“{r.visit.preset.name}” is on, just for now. <span className="wy-ends"><button type="button" onClick={() => end(keep)}>Keep</button> <button type="button" onClick={() => end(back)}>Back to my usual</button></span></>
        : "The page can adapt to you. Try\u00a0anything."}
      footer={editing && <><button type="submit" form={form} className="rx-btn is-main">Save</button><button type="button" className="rx-btn" onClick={cancel}>Cancel</button></>}
    >
      <div ref={body} className={editing ? undefined : "wy-list"} onKeyDown={onKey}>
        {editing ? (
          <>
            <PresetForm
              id={form} title={title} draft={editing.draft} spacing={editing.preset?.comfort ?? r.settings.comfort} own={own} editing={editing.preset?.id}
              onChange={(patch) => setEditing((e) => e && { ...e, draft: { ...e.draft, ...patch } })} onSave={() => void save()}
            />
            {failed && <p className="rx-error" role="alert">That couldn’t be saved. Please try again.</p>}
          </>
        ) : (
          <>
            <Feelings own={own} onUse={use} onEdit={edit} />
            <AidSwitches onSave={() => edit(null)} />
            <Group title="Another way in">
              {WAYS.map((w) => <Go key={w.id} {...w} name={w.id === "listen" && r.narr?.playing ? "Pause listening" : w.name} onGo={() => go(w.id)} />)}
              {MORE.filter((w) => r.can(w.id)).map((w) => <Go key={w.id} {...w} onGo={() => go(w.id)} />)}
            </Group>
            <Group title="Comfort">
              <Go icon="type" name="Text, spacing and colours" about="Larger letters, more room, another typeface." onGo={text} />
            </Group>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** A row that leads somewhere else. */
function Go({ icon, name, about, onGo }: { icon: string; name: string; about: string; onGo(): void }) {
  return (
    <button type="button" className="rx-row wy-go" onClick={onGo}>
      <Icon name={icon} /><span className="rx-words"><b>{name}</b><small>{about}</small></span>
    </button>
  );
}
