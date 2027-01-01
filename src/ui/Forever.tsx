// The one question before something is deleted for good: it names what goes, and offers a backup first.
import { useEffect, useRef, useState } from "react";
import { syncFirst } from "../lib/autoSync";
import { deleteForGood, whatGoes, type Loss, type Target } from "../lib/forever";
import { downloadBackup } from "./backup";
import { messageFor } from "./errors";
import { toast } from "./toast";
import "./export/export.css";
import { trapTab } from "./focusTrap";

const count = (n: number, one: string, many = `${one}s`) => (n ? `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}` : "");
const list = (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0] ?? "");

export function lossText({ names, items, highlights, words = 0, notes, cards, actions, stays = 0 }: Loss): string {
  if (!names.length) return "This was brought back on another device, so there is nothing to delete.";
  const single = names.length === 1;
  // A saved word's name is only the word, so say what it is.
  const kind = single && !items && words === 1 && !highlights ? "The saved word " : "";
  const what = single ? `${kind}“${names[0].length > 90 ? `${names[0].slice(0, 90)}…` : names[0]}”` : `Everything in Trash`;
  const own = (n: number, table: boolean) => (single && table && n === 1 && !items ? 0 : n);
  const rest = list([
    single ? "" : count(items, "item"), count(own(highlights, true), "highlight"), count(own(words, true), "saved word"), count(own(notes, true), "note"), count(own(cards, true), "flashcard"), count(own(actions, true), "action"),
  ].filter(Boolean));
  const said = `${what}${rest ? `${single ? " with " : ": "}${rest}` : ""}`;
  // A passage often ends with its own full stop.
  const notesStay = stays ? ` ${stays === 1 ? "Your note" : `Your ${stays.toLocaleString("en-GB")} notes`} on ${items === 1 ? "it stay" : "them stay"}${stays === 1 ? "s" : ""} in Notes.` : "";
  return `${said}${/[.!?।…]”$/.test(said) ? "" : "."}${notesStay} On all your devices. This can’t be undone.`;
}

export function Forever({ targets, onClose }: { targets: Target[]; onClose(deleted: boolean): void }) {
  const [loss, setLoss] = useState<Loss | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current!;
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
    // What another device restored or added since is brought in before the question is put.
    syncFirst().then(() => whatGoes(targets)).then(setLoss, (e) => { toast(messageFor(e), true); onClose(false); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const go = async () => {
    setBusy(true);
    try { await deleteForGood(targets); toast("Deleted for good"); onClose(true); } catch (e) { toast(messageFor(e), true); onClose(false); }
  };
  return (
    <dialog ref={box} className="take" aria-labelledby="forever-h" aria-describedby="forever-t" onClose={() => onClose(false)} onKeyDown={(e) => trapTab(e.currentTarget, e)}>
      <div className="take-in">
        <div className="take-head"><h2 id="forever-h">Delete for good?</h2></div>
        <div className="take-body" aria-live="polite"><p id="forever-t" dir="auto">{loss ? lossText(loss) : "Looking…"}</p>{loss?.files && <p>A backup keeps your words, not files: originals, recordings and photos of pages aren’t in it.</p>}</div>
        <div className="take-foot">
          <button type="button" className="btn" autoFocus onClick={() => onClose(false)}>Cancel</button>
          <button type="button" className="btn" disabled={busy} onClick={() => void downloadBackup().catch((e) => toast(messageFor(e), true))}>Save a backup first</button>
          <button type="button" className="btn forever-go" disabled={busy || !loss?.names.length} onClick={() => void go()}>Delete for good</button>
        </div>
      </div>
    </dialog>
  );
}
