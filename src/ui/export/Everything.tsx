// Settings, under Backup: everything once more as files other programs open. The size is said first.
import { useState } from "react";
import { downloadBlob, stamp } from "../download";
import { messageFor } from "../errors";
import { Icon } from "../icons";
import { toast } from "../toast";

const size = (bytes: number) => (bytes < 1024 * 1024 ? "under 1 MB" : `about ${Math.round(bytes / 1024 / 1024).toLocaleString("en-GB")} MB`);

export function Everything() {
  const [found, setFound] = useState<{ items: number; bytes: number } | null>(null);
  const [busy, setBusy] = useState("");
  const run = async (what: string, job: () => Promise<void>) => {
    setBusy(what);
    try { await job(); } catch (e) { toast(messageFor(e), true); }
    setBusy("");
  };
  const look = () => run("Looking…", async () => setFound(await (await import("../../lib/export/everything")).everythingSize()));
  const make = () => run("Preparing…", async () => {
    const [{ everythingZip }, { getSettings }, { linkHere }, { DEFAULT_MEANINGS }] = await Promise.all([import("../../lib/export/everything"), import("../../lib/repo"), import("./Sheet"), import("../../lib/meanings")]);
    const zip = await everythingZip((await getSettings()).meanings ?? DEFAULT_MEANINGS, linkHere, (i, of) => setBusy(`Preparing ${i.toLocaleString("en-GB")} of ${of.toLocaleString("en-GB")}…`));
    downloadBlob(zip, `paperdesk-everything-${stamp()}.zip`);
    toast("Saved to your downloads");
  });
  return (
    <div className="set-row">
      <div><b>Everything, readable without Paperdesk</b><p className="muted">A zip with a Markdown file for each item, your notes, flashcards and actions, and the original files on this device. It can’t be put back in: keep the backup above for that.</p>
        {found && <p role="status">{found.items.toLocaleString("en-GB")} {found.items === 1 ? "item" : "items"}, {size(found.bytes)} before packing.</p>}</div>
      <button className="btn" type="button" disabled={!!busy} onClick={() => void (found ? make() : look())}><Icon name="download" />{busy || (found ? "Save the zip" : "Make a readable copy")}</button>
    </div>
  );
}
