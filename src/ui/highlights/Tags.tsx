// Every tag on highlights and items, with how often it is used: rename (to another tag's name to join them), or
// take it away everywhere.
import { useState } from "react";
import { fold } from "../../lib/search";
import { docPlaces, listDocs, useLive, allHighlights } from "../notesDeps";
import { messageFor } from "../errors";
import { Dialog } from "../Folders";
import { Icon } from "../icons";
import { toast } from "../toast";
import { useCounting } from "./counting";
import type { Said } from "./Undo";
import { TAG_MAX, cleanTag, countTags, retag, type TagCount } from "./tags";

const uses = (t: TagCount) => [t.highlights && `${t.highlights} highlight${t.highlights === 1 ? "" : "s"}`, t.items && `${t.items} item${t.items === 1 ? "" : "s"}`].filter(Boolean).join(", ");

export function TagsDialog({ onClose, say, onRenamed }: { onClose(): void; say(s: Said): void; onRenamed(from: string, to: string): void }) {
  // Not counted: highlights of an item in Trash.
  const tags = useLive(async () => {
    const gone = new Set((await docPlaces()).filter((d) => d.deleted).map((d) => d.id));
    return countTags((await allHighlights()).filter((h) => !gone.has(h.docId)), await listDocs());
  }, [], null as TagCount[] | null);
  const [editing, setEditing] = useState<{ from: string; to: string } | null>(null), [busy, setBusy] = useState(false), { line, run } = useCounting();
  const change = async (from: string, to: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const joined = !!to && !!tags?.some((t) => fold(t.name) === fold(to) && fold(t.name) !== fold(from));
      const { undo } = await run("Changing", (told) => retag(from, to, told));
      onRenamed(from, cleanTag(to));
      say({ text: !to ? `Removed the tag “${from}”` : joined ? `“${from}” joined with “${cleanTag(to)}”` : `Renamed to “${cleanTag(to)}”`, undo });
      setEditing(null);
      onClose();
    } catch (e) { toast(`That couldn’t be changed. ${messageFor(e)}`, true); }
    finally { setBusy(false); }
  };
  const to = cleanTag(editing?.to ?? "");
  const joins = !!editing && !!tags?.some((t) => fold(t.name) === fold(to) && fold(t.name) !== fold(editing.from));
  return (
    <Dialog title="Tags" onClose={onClose} onSubmit={() => { if (editing && to && to !== editing.from) void change(editing.from, to); }}
      foot={<button className="btn" type="button" onClick={onClose}>Done</button>}>
      {line && <p className="muted" role="status">{line}</p>}
      {tags && !tags.length && <p className="muted">No tags yet.</p>}
      <ul className="hl-taglist">
        {tags?.map((t) => (
          <li key={t.name}>
            {editing?.from === t.name ? (
              <>
                <input aria-label={`New name for “${t.name}”`} value={editing.to} maxLength={TAG_MAX} autoFocus autoCapitalize="none" onChange={(e) => setEditing({ from: t.name, to: e.target.value })} />
                <button type="submit" className="btn sm primary" disabled={busy || !to || to === t.name}>{joins ? "Join" : "Rename"}</button>
                <button type="button" className="btn sm ghost" onClick={() => setEditing(null)}>Cancel</button>
              </>
            ) : (
              <>
                <span><b>{t.name}</b><small>{uses(t)}</small></span>
                <button type="button" className="btn sm ghost" aria-label={`Rename the tag ${t.name}`} title="Rename" onClick={() => setEditing({ from: t.name, to: t.name })}><Icon name="pencil" /></button>
                <button type="button" className="btn sm ghost" aria-label={`Remove the tag ${t.name} everywhere`} title="Remove everywhere" disabled={busy} onClick={() => void change(t.name, "")}><Icon name="trash" /></button>
              </>
            )}
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
