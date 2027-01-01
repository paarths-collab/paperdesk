// The recording's part of the voice sheet: whether it reads, telling it where it is, and adding one.
import type { Doc } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { useReader } from "../reader";
import { Toggle } from "../sheet";
import { useActive } from "./active";
import { chaptersOf } from "./chapters";
import { RecordingPanel } from "./Panel";
import { loadSet, saveSet, soundHere } from "./store";

export function VoiceRows({ doc }: { doc: Doc }) {
  const { api, narr } = useReader(), active = useActive();
  const set = useLive(() => loadSet(doc.id).catch(() => null), [doc.id], null);
  const here = useLive(async () => (set ? soundHere(doc.id, set).catch(() => false) : false), [doc.id, set?.stamp, set?.from], false);
  return (
    <div className="ab-rows">
      {set && here && <Toggle name={set.from === "book" ? "The book’s own narration" : "Read with the recording"} icon="headphones" on={!set.off} onChange={(on) => void saveSet(doc.id, { ...set, off: !on })} />}
      {active?.pick && narr?.active && <button type="button" className="rx-btn" onClick={active.pick}>Tap the sentence you hear</button>}
      {api && <RecordingPanel doc={doc} chapters={() => chaptersOf(api.root)} button="rx-btn" />}
    </div>
  );
}
