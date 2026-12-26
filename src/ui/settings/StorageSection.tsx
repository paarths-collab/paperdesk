// What this browser keeps: the library itself, copies of its pictures, and the files it was made from.
import { useEffect, useState } from "react";
import { forgetPictures, keepWholeLibrary, MOST, setKeepsPictures, stopPictures, useKeepsPictures, usePicturePause, type Pause } from "../../lib/pictureKeeper";
import { keptPictures, type Kept } from "../../lib/pictures";
import { filesSize, removeAllSounds, soundSize, useLive } from "../deps";
import { messageFor } from "../errors";
import { toast } from "../toast";
import { Row, Section, Switch } from "./parts";

const MB = 1024 * 1024;
export const size = (bytes: number) => (bytes < MB ? "less than 1 MB" : `${Math.round(bytes / MB).toLocaleString()} MB`);
export const count = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? "" : "s"}`;
const NOTHING: Kept = { items: 0, pictures: 0, bytes: 0, todo: 0, asked: 0, later: 0, laterAsked: 0 };

/** Why no pictures come in at the moment. */
const WHY: Record<Exclude<Pause, "off">, string> = {
  "": "",
  unsupported: "This browser can’t keep pictures. You see them while you’re connected.",
  "no-server": "Keeping pictures needs Paperdesk’s own server, and there is none here. You see them while you’re connected.",
  "signed-out": "Pictures come when you’re signed in.",
  offline: "More pictures come when you’re connected again.",
  saving: "More pictures wait: the connection is very slow, or this device is saving data.",
};

export function StorageSection() {
  return (
    <Section id="storage" title="Local storage" lead="Your library is kept in this browser, so you can read it without a connection.">
      <Pictures />
      <OriginalFiles />
      <Sound />
      <Protection />
      {/* Written by the build (scripts/licences.mjs). Whoever shares the software asks for this. */}
      <p className="muted small set-foot">Paperdesk is built with open-source software and typefaces: <a href="/licences.txt" target="_blank">licences of the software</a>, <a href="/typefaces.txt" target="_blank">licences of the typefaces</a>.</p>
    </Section>
  );
}

function Pictures() {
  const keeps = useKeepsPictures();
  const kept = useLive(() => keptPictures().catch(() => NOTHING), [], NOTHING);
  // What waits for its next try isn't being fetched, and data saving and the switch still hold what nobody asked for.
  const due = kept.asked - kept.laterAsked, pause = usePicturePause(due > 0), others = usePicturePause();
  const getting = others === "saving" || others === "off" ? due : kept.todo - kept.later;
  const never = pause === "unsupported" || pause === "no-server";
  const run = (what: () => Promise<void>) => void what().catch((e) => toast(messageFor(e), true));
  const here = kept.pictures ? `${count(kept.pictures, "picture")} from ${count(kept.items, "item")}. They take ${size(kept.bytes)}, and never more than ${size(MOST)}.` : "None yet.";
  const coming = pause === "off" || !(kept.todo || never) ? "" : WHY[pause] || (getting ? `Getting the pictures of ${count(getting, kept.pictures ? "more item" : "item")}.` : "");
  function remove() {
    if (!confirm(`Remove ${count(kept.pictures, "picture")} from this device?\n\nYour articles stay as they are. You see their pictures while you’re connected.`)) return;
    run(async () => { await forgetPictures(); toast("Pictures removed from this device"); });
  }
  return <>
    <Row name="Keep pictures for offline reading" about="Pictures in what you save or open are copied to this device. A copy shows without a connection, and its website doesn’t see when you read. A picture with no copy here loads from its own site.">
      <Switch name="Keep pictures for offline reading" on={keeps} onChange={setKeepsPictures} />
    </Row>
    {/* A screen reader says why they don't come, but doesn't count along. The second click of a double-click doesn't stop what the first began. */}
    <Row name="Pictures on this device" about={<>{here} <span role="status" aria-busy={!pause}>{coming}</span></>}>
      <div className="row">
        {kept.asked > 0 ? <button type="button" className="btn" onClick={(e) => { if (e.detail < 2) run(stopPictures); }}>Stop</button>
          : !never && <button type="button" className="btn" onClick={() => run(keepWholeLibrary)}>Get them for the whole library</button>}
        {kept.pictures > 0 && <button type="button" className="btn" onClick={remove}>Remove them</button>}
      </div>
    </Row>
  </>;
}

const NONE = { files: 0, bytes: 0 };

/** What the paid voice has said, kept for listening again. */
function Sound() {
  const { files, bytes } = useLive(() => soundSize().catch(() => NONE), [], NONE);
  if (!files) return null;
  const remove = () => {
    if (!confirm("Remove the sound made by the paid voice from this device?\n\nListening to it again would make it again, and that costs money.")) return;
    removeAllSounds().then(() => toast("Sound removed from this device"), (e) => toast(messageFor(e), true));
  };
  return <Row name="Sound for listening" about={`Made by the paid voice and kept for listening without a connection: ${size(bytes)}.`}><button type="button" className="btn" onClick={remove}>Remove it</button></Row>;
}

function OriginalFiles() {
  const all = useLive<{ files: number; bytes: number; recorded?: number }>(() => filesSize().catch(() => NONE), [], NONE), sound = useLive(() => soundSize().catch(() => NONE), [], NONE);
  const files = all.files - sound.files, bytes = all.bytes - sound.bytes;
  return <>
    {files > 0 && <Row name="Files you added" about={`${count(files, "original file")}, ${size(bytes)}. They stay on this device.`} />}
    {!!all.recorded && <Row name="Recordings you added" about={`${size(all.recorded)}. They stay on this device. Each can be removed on its item’s page.`} />}
  </>;
}

/** Whether the browser may clear the library when the device runs out of room. */
function Protection() {
  const [promised, setPromised] = useState<boolean | null>(null);
  useEffect(() => { void navigator.storage?.persisted?.().then(setPromised).catch(() => {}); }, []);
  async function ask() {
    const yes = !!await navigator.storage?.persist?.().catch(() => false);
    setPromised(yes);
    toast(yes ? "This browser will keep your library" : "This browser hasn’t promised it. Your library is still saved here.");
  }
  return <>
    <Row name="Keep my library when space runs low" about={promised ? "This browser has promised to keep your library. A backup file still helps if you lose this device." : "Ask this browser for a promise. Keep a backup file as well."}>
      {!promised && <button type="button" className="btn" onClick={() => void ask()}>Protect my library</button>}
    </Row>
    {promised === false && <p className="status err" role="status">This browser hasn’t promised to keep your library. If storage runs low it may be cleared, snapshots included, so export a backup file regularly (Back up and restore, above).</p>}
  </>;
}
