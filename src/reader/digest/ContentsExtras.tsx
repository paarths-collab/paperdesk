// What the contents list gets from the digests: making a list for a long text without headings (at once and without
// AI, by stretches of a few minutes named by their first words; with AI, on request, named by what they say), and
// changing such a list.
import { useState } from "react";
import { CONTENTS, firstWords, LIST_WORDS, stretches, type ContentsPart } from "../../lib/digest";
import { askOnce, textKey } from "../../lib/once";
import { findQuote } from "../../lib/quotes";
import { keep, keptId, removeKept } from "../../lib/study";
import { AiProblem, AiWait, useAiTask } from "../../ui/AiTask";
import { useAiHelp } from "../aiHelp";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { unitsOf } from "../units";
import "./digest.css";

/** Parts named in one request, and how much of each goes along. */
const AT_ONCE = 7, EXCERPT = 6000;

export function ContentsExtras({ parts, by, made }: { parts: ContentsPart[]; by: string; /** The list on screen is the made one. */ made: boolean }) {
  const r = useReader(), { api, doc, toast } = r, ai = useAiHelp(), task = useAiTask<null>(), [editing, setEditing] = useState(false);
  if (!api || (!made && (api.sections().some((s) => s.el) || api.totalWords < LIST_WORDS))) return null;
  const text = api.text();
  const save = (next: ContentsPart[], wrote = by) => keep(doc.id, CONTENTS, "", { parts: next }, wrote).catch(() => toast("Couldn’t save the list", true));

  const make = () => void save(stretches(text, unitsOf(api).blocks.filter((b) => !b.heading), api.totalWords), "");
  const name = () => void task.run(async (signal) => {
    const next = parts.map((p) => ({ ...p }));
    const excerpt = (i: number) => text.slice(next[i].at, Math.min(next[i + 1]?.at ?? text.length, next[i].at + EXCERPT));
    let wrote = "";
    for (let from = 0; from < next.length; from += AT_ONCE) {
      const some = next.slice(from, from + AT_ONCE).map((_, i) => from + i), passage = some.map((i, n) => `[${n + 1}]\n${excerpt(i)}`).join("\n\n");
      const got = await askOnce("digest", { docId: doc.id, kind: "contents-names", key: `${next[from].at}-${textKey(passage)}` }, {
        prompt: `Give me titles for a contents list: one point for each of the ${some.length} numbered parts.`,
        context: ai.context({ text: "", passage: { text: passage, section: "Parts to name" } }), signal,
      });
      wrote = got.by;
      got.data.points.forEach((p, n) => {
        // By its place in the answer, unless its words are clearly another part's.
        const own = some[n], i = own !== undefined && findQuote(excerpt(own), p.quote) ? own : some.find((k) => findQuote(excerpt(k), p.quote)) ?? own;
        if (i !== undefined && p.text.trim()) next[i].title = p.text.trim();
      });
    }
    await save(next, wrote);
    return { data: null, by: wrote };
  });
  const change = (at: number, title: string) => save(parts.map((p) => (p.at === at ? { ...p, title: title.trim() || firstWords(p.first) } : p)));
  const drop = (gone: ContentsPart) => {
    const next = parts.filter((p) => p !== gone);
    void (next.length ? save(next) : removeKept(keptId(doc.id, CONTENTS)));
    toast("Removed from the list", false, { label: "Undo", run: () => void save(parts) });
  };

  if (!made) {
    return (
      <div className="dg-contents">
        <button type="button" className="rx-btn" onClick={make}><Icon name="list" />Make a contents list</button>
        <p className="rx-note">Paperdesk cuts the text into parts of a few minutes. The text itself stays as it is.</p>
      </div>
    );
  }
  if (editing) {
    return (
      <div className="dg-contents">
        <ul className="dg-edit">
          {parts.map((p) => (
            <li key={`${p.at}${p.title}`}>
              <input className="rx-field" aria-label={`Name of the part that begins “${firstWords(p.first, 5)}”`} defaultValue={p.title} maxLength={80}
                onBlur={(e) => { if (e.target.value !== p.title) void change(p.at, e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
              <button type="button" className="nv-icon" aria-label={`Remove “${p.title}” from the list`} title="Remove from the list" onClick={() => drop(p)}><Icon name="trash" /></button>
            </li>
          ))}
        </ul>
        <button type="button" className="rx-btn" onClick={() => setEditing(false)}>Done</button>
      </div>
    );
  }
  return (
    <div className="dg-contents">
      {task.state === "asking" && <AiWait onStop={task.stop}>Naming the parts…</AiWait>}
      {task.state === "failed" && <AiProblem error={task.error} onRetry={name} />}
      <p className="rx-note">{by ? `Named by AI (${by}).` : "This list was made by Paperdesk; each part is named by its first words."}</p>
      <div className="dg-row">
        {!by && ai.ready && ai.mayReadAlong && task.state !== "asking" && <button type="button" className="rx-btn" onClick={name}><Icon name="sparkles" />Name the parts with AI</button>}
        <button type="button" className="rx-btn is-quiet" onClick={() => setEditing(true)}><Icon name="pencil" />Edit this list</button>
      </div>
    </div>
  );
}
