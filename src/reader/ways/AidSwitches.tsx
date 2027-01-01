// "While you read": one switch for each reading aid. They work on the page at once.
import { useState } from "react";
import { WPM_MAX, WPM_MIN } from "../../lib/reading";
import type { ReadingModes } from "../../lib/types";
import { SlowHard } from "../language/SlowHard";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { Group, Seg, Slide, Toggle } from "../sheet";
import { AIDS, FOR_NOW, GUIDE, GUIDES, PHRASE, SPEED, aMinute, allOff, anyOn } from "./aids";
import { useUnhurried } from "./unhurried";

export function AidSwitches({ onSave }: { onSave(): void }) {
  const r = useReader(), { modes } = r.settings;
  // What was on before "All off", so the same button can bring it back.
  const [before, setBefore] = useState<ReadingModes | null>(null);
  const change = (patch: Partial<ReadingModes>) => { setBefore(null); r.onSettings({ modes: { ...modes, ...patch } }); };
  const [wpm, setWpm] = useUnhurried(modes.wpm, (v) => change({ wpm: v }));
  const [phrase, setPhrase] = useUnhurried(modes.phrase, (v) => change({ phrase: v }));
  return (
    <Group title="While you read" about={r.visit && FOR_NOW}>
      <div className="wy-guide">
        <div className="rx-row"><Icon name="ways" /><span className="rx-words"><b>{GUIDE.name}</b><small>{GUIDE.about}</small></span></div>
        <Seg name={GUIDE.name} value={modes.guide} options={GUIDES} onPick={(guide) => change({ guide })} />
        {modes.guide === "phrase" && <Slide name={PHRASE} min={3} max={5} value={phrase} onChange={setPhrase} />}
        {modes.guide !== "off" && <Slide name={SPEED} min={WPM_MIN} max={WPM_MAX} step={10} value={wpm} show={aMinute} onChange={setWpm} />}
      </div>
      <SlowHard />
      {AIDS.map((a) => <Toggle key={a.id} name={a.name} about={a.about} icon={a.icon} on={modes[a.id]} onChange={(on) => change({ [a.id]: on })} />)}
      <div className="wy-acts">
        {anyOn(modes) ? <button type="button" className="rx-btn" onClick={() => { r.onSettings({ modes: allOff(modes) }); setBefore(modes); }}>All off</button>
          : before && <button type="button" className="rx-btn" onClick={() => change(before)}>Undo “All off”</button>}
        <button type="button" className="rx-btn wy-save" onClick={onSave}>Save as my own…</button>
      </div>
    </Group>
  );
}
