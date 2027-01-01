// "Save this question": keeps what was asked as a button of one's own.
import { useEffect, useRef, useState } from "react";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { added, isSaved, MAX_QUESTIONS, nameFor } from "./questions";

export function SaveQuestion({ ask }: { ask: string }) {
  const r = useReader(), list = r.settings.questions ?? [];
  const [open, setOpen] = useState(false), [name, setName] = useState(""), [toolbar, setToolbar] = useState(false);
  // The whole form comes into sight, not only the field that has the cursor.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { if (open) form.current?.scrollIntoView?.({ block: "nearest" }); }, [open]);
  if (isSaved(list, ask)) return null;
  if (!open) return <button type="button" className="kit-btn" onClick={() => { setName(nameFor(ask)); setOpen(true); }}><Icon name="bookmark" />Save this question</button>;
  if (list.length >= MAX_QUESTIONS) return <p className="rp-meta rp-save-full">You have {MAX_QUESTIONS} saved questions. <a href="#/settings?section=ai">Remove one in Settings</a> to save another.</p>;
  return (
    <form ref={form} className="rp-save" onSubmit={(e) => { e.preventDefault(); r.onSettings({ questions: added(list, ask, name, toolbar) }); r.toast("Question saved"); setOpen(false); }}>
      <label>What the button says<input className="rp-input" value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} /></label>
      <label className="rp-check"><input type="checkbox" checked={toolbar} onChange={(e) => setToolbar(e.target.checked)} />Also offer it for selected words</label>
      <div className="rp-actions">
        <button type="submit" className="kit-btn">Save</button>
        <button type="button" className="kit-btn" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}
