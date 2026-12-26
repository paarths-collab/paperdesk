// A press on a note's mark opens the note there and then, instead of jumping to the end of the book and back.
import { useEffect, useState } from "react";
import { aloud } from "../listen/spoken";
import { followLink } from "../nav/links";
import { useReader } from "../reader";
import { Sheet, Toggle } from "../sheet";
import { unitsOf } from "../units";
import { noteFor, noteHtml } from "./find";
import "./notes.css";

export function Footnotes() {
  const r = useReader(), { root, api, setSheet } = r;
  const [open, setOpen] = useState<{ mark: string; html: string; id: string; start: number; end: number } | null>(null);
  aloud.notes = !!r.settings.voice.notes;

  // Each mark gets a name a screen reader can say. (Only attributes: the text stays as it is.)
  useEffect(() => {
    if (!root) return;
    for (const a of root.querySelectorAll('a[href^="#"]')) {
      const found = noteFor(a, root);
      if (!found) continue;
      a.setAttribute("aria-label", `Note ${found.mark.replace(/[[\]()]/g, "")}`);
      a.setAttribute("aria-haspopup", "dialog");
      a.setAttribute("data-note", "");
    }
  }, [root, api]);
  useEffect(() => {
    if (!root || !api) return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element).closest("a[data-note]"), found = a && noteFor(a, root);
      if (!a || !found) return;
      e.preventDefault();
      e.stopPropagation();
      const start = api.offsetOf(found.note, 0);
      setOpen({ mark: found.mark.replace(/[[\]()]/g, ""), html: noteHtml(found), id: a.getAttribute("href")!.slice(1), start, end: start + (found.note.textContent ?? "").length });
      setSheet("footnote");
    };
    root.addEventListener("click", onClick);
    return () => root.removeEventListener("click", onClick);
  }, [root, api, setSheet]);

  if (!open) return null;
  const go = () => { setSheet(null); const id = open.id; requestAnimationFrame(() => followLink(api, decodeURIComponent(id))); };
  const listen = () => {
    setSheet(null);
    const at = unitsOf(api!).at(open.start, "sentence");
    api!.narrator.playAt(at?.[0] ?? open.start, open.end);
  };
  return (
    <Sheet id="footnote" title={`Note ${open.mark}`} at="side" className="fn-sheet" footer={<>
      <button type="button" className="rx-btn is-main" data-first onClick={() => setSheet(null)}>Back</button>
      <button type="button" className="rx-btn" onClick={go}>Go there</button>
      <button type="button" className="rx-btn is-quiet" onClick={listen}>Listen</button>
    </>}>
      {/* The words are the item's own, taken from the page as it is shown (already made safe). */}
      <div className="fn-words" lang={root?.lang || undefined} dir="auto" dangerouslySetInnerHTML={{ __html: open.html }} />
      <Toggle name="Read notes aloud" about="When Paperdesk reads to you" on={!!r.settings.voice.notes} onChange={(notes) => r.onSettings({ voice: { ...r.settings.voice, notes } })} />
    </Sheet>
  );
}
