// Settings → AI: the person's own questions, saved from the Ask tab of the reader. Renamed, ordered and removed here.
import type { SavedQuestion, Settings } from "../../lib/types";
import { moved, nameFor } from "../../reader/ask/questions";
import { saveSettings } from "../common";
import { toast } from "../toast";
import { Icon } from "../icons";
import "./questions.css";

export function QuestionsSection({ settings }: { settings: Settings }) {
  const list = settings.questions ?? [];
  if (!list.length) return null;
  const save = (questions: SavedQuestion[]) => saveSettings({ questions });
  const change = (id: string, patch: Partial<SavedQuestion>) => save(list.map((q) => (q.id === id ? { ...q, ...patch } : q)));
  const remove = (q: SavedQuestion) => {
    void save(list.filter((x) => x.id !== q.id));
    toast(`Removed “${q.name}”`, false, { label: "Undo", run: () => void save(list) });
  };
  return (
    <div className="set-row col">
      <div><b>Your questions</b><p className="muted">Saved from Ask AI. Each is a button there.</p></div>
      <ul className="set-questions">
        {list.map((q, i) => (
          <li key={q.id}>
            <input defaultValue={q.name} key={q.name} maxLength={60} aria-label={`Name of the question “${q.name}”`}
              onBlur={(e) => { const name = e.target.value.trim() || nameFor(q.ask); e.target.value = name; if (name !== q.name) void change(q.id, { name }); }}
              onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
            <p className="muted small">{q.ask}</p>
            <label><input type="checkbox" checked={!!q.inToolbar} onChange={(e) => void change(q.id, { inToolbar: e.target.checked || undefined })} />For selected words</label>
            <span>
              <button type="button" className="btn" aria-label={`Move “${q.name}” up`} disabled={!i} onClick={() => void save(moved(list, q.id, -1))}>Up</button>
              <button type="button" className="btn" aria-label={`Move “${q.name}” down`} disabled={i === list.length - 1} onClick={() => void save(moved(list, q.id, 1))}>Down</button>
              <button type="button" className="btn" aria-label={`Remove “${q.name}”`} onClick={() => remove(q)}><Icon name="trash" />Remove</button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
