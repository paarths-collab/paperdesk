// "How are you feeling?": the six moods, then the mixes someone saved themselves. One tap uses one for this visit.
import { useRef, useState } from "react";
import { MOODS } from "../../lib/presets";
import { removePreset, savePreset } from "../../lib/study";
import type { Preset } from "../../lib/types";
import { useReader } from "../reader";
import { Group, Tile } from "../sheet";
import { Icon } from "../shared";
import { holds, inUse, outOfDate } from "./aids";
import { rowOf, useGoTo } from "./goTo";

export function Feelings({ own, onUse, onEdit }: { own: readonly Preset[]; onUse(p: Preset): void; onEdit(p: Preset): void }) {
  const r = useReader(), on = (p: Preset) => inUse(p, r.settings, r.visit);
  // Focus starts at the one in use, else at the first.
  const first = MOODS.find((m) => on(m.preset))?.id ?? MOODS[0].id;
  return (
    <>
      <Group title="How are you feeling?">
        <div className="rx-tiles is-two wy-moods">
          {MOODS.map((m) => <Tile key={m.id} emoji={m.emoji} name={m.name} note={m.note} first={m.id === first} on={on(m.preset)} onPick={() => onUse(m.preset)} />)}
        </div>
      </Group>
      <Own list={own} onUse={onUse} onEdit={onEdit} />
    </>
  );
}

/** What was just done to a preset, and how it was before. */
interface Done { was: Preset; text: string }

function Own({ list, onUse, onEdit }: { list: readonly Preset[]; onUse(p: Preset): void; onEdit(p: Preset): void }) {
  const r = useReader(), box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(""), [done, setDone] = useState<Done | null>(null), [failed, setFailed] = useState(false);
  const goTo = useGoTo(box);
  const change = async (p: Preset, work: () => Promise<unknown>, said: string) => {
    try { await work(); } catch { return setFailed(true); }
    setFailed(false); setOpen("");
    setDone(said ? { was: p, text: said } : null);
    // The pressed button goes away, so the focus moves to Undo, and after that back to the preset.
    goTo(`${rowOf(p.id)} ${said ? ".wy-undo" : ".rx-tile"}`);
  };
  /** Saves it, also where it is in use. */
  const put = async (p: Preset) => { const saved = await savePreset(p); if (r.visit?.preset.id === p.id) r.setVisit({ ...r.visit, preset: saved }); };
  const update = (p: Preset) => void change(p, () => put({ ...p, modes: r.settings.modes, comfort: p.comfort && r.settings.comfort }), `“${p.name}” is updated.`);
  const remove = (p: Preset) => void change(p, () => removePreset(p.id), `“${p.name}” is deleted.`);
  const undo = (p: Preset) => void change(p, () => put(p), "");
  // A deleted one keeps its place in the list, with Undo in it.
  const rows = done && !list.some((p) => p.id === done.was.id) ? [...list, done.was].sort((a, b) => a.created - b.created) : list;
  if (!rows.length) return null;
  return (
    <Group title="Your own">
      <div className="wy-own" ref={box}>
        {rows.map((p) => {
          const more = open === p.id, gone = !list.includes(p);
          return (
            <div key={p.id} data-id={p.id}>
              {!gone && (
                <div className="wy-mine">
                  <Tile name={p.name} note={holds(p)} on={inUse(p, r.settings, r.visit)} onPick={() => onUse(p)} />
                  <button type="button" className="wy-more" aria-label={`Change “${p.name}”`} aria-expanded={more} onClick={() => { setOpen(more ? "" : p.id); setDone(null); }}><Icon name="more" /></button>
                </div>
              )}
              {more && !gone && (
                <div className="wy-acts">
                  {outOfDate(p, r.settings) && <button type="button" className="rx-btn" onClick={() => update(p)}>Update to how it is set now</button>}
                  <button type="button" className="rx-btn" onClick={() => onEdit(p)}>Rename or change…</button>
                  <button type="button" className="rx-btn" onClick={() => remove(p)}>Delete</button>
                </div>
              )}
              {done?.was.id === p.id && (
                <p className="wy-done" role="status"><span>{done.text}</span> <button type="button" className="rx-btn wy-undo" onClick={() => undo(done.was)}>Undo</button></p>
              )}
            </div>
          );
        })}
      </div>
      {failed && <p className="rx-error" role="alert">That couldn’t be saved. Please try again.</p>}
    </Group>
  );
}
