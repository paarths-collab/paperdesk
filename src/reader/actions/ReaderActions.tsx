// "What can I do with this?": advice in the text becomes actions and habits. It looks at the part someone just read,
// the section they are in or what they marked. Without AI it shows the sentences that read like advice, as they
// stand, and the person puts them in their own words; on request the AI words suggestions, each tied to its place.
// Nothing is added by itself. It also offers a reminder that has come while reading.
import { useTyped } from "../typed";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readData, askOnce, known } from "../../lib/once";
import { meaningOf } from "../../lib/meanings";
import { addTask, listTasks, removeTask, updateTask } from "../../lib/study";
import { changeRepeat, dayMark, isVague, VAGUE_HINT, withCue } from "../../lib/tasks";
import type { Task } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { keepPlace, placesOf } from "../../ui/actions/places";
import { useDueReminder } from "../../ui/actions/reminders";
import { AiBy, AiProblem, AiWait, useAiTask } from "../../ui/AiTask";
import { mayLose, useAsksToLeave } from "../../ui/leave";
import { hrefFor, parseHash } from "../../ui/router";
import { useAiHelp } from "../aiHelp";
import { useCommand, useReader } from "../reader";
import { WithoutAi } from "../rescue/bits";
import { Icon } from "../shared";
import { Seg, Sheet } from "../sheet";
import { addedFor, asking, draftFor, fromMarks, fromPart, partHere, placed, type Range, type Suggestion } from "./suggest";
import "./actions.css";

type Scope = "part" | "marks";
/** What the sheet was opened about. `n` is another number each time, so it starts afresh. */
interface About { n: number; scope: Scope; part: Range; asked: boolean }

export function ReaderActions() {
  const r = useReader(), [about, setAbout] = useState<About | null>(null), count = useRef(0);
  useCommand("actions", ({ offset, end, text }) => {
    if (!r.api) return false;
    const given = offset !== undefined && end !== undefined && end > offset;
    setAbout({ n: ++count.current, scope: text === "highlights" ? "marks" : "part", part: given ? { start: offset, end, name: "" } : partHere(r), asked: given });
    r.setSheet("act");
    return true;
  });
  useReminderOffer();
  return about && r.sheet === "act" && r.api ? <Act key={about.n} about={about} /> : null;
}

/** A reminder whose time has come waits at the bottom of the page: it never interrupts. */
function useReminderOffer() {
  const { offer, withdraw } = useReader(), due = useDueReminder();
  const latest = useRef(due);
  latest.current = due;
  const id = due?.task.id, text = due?.task.text;
  useEffect(() => {
    if (!id) return;
    offer({ id: "reminder", icon: "task", text, detail: "Your reminder", priority: -2, onDismiss: () => latest.current?.dismiss(), actions: [{ label: "Done", run: () => latest.current?.done() }, { label: "In an hour", run: () => latest.current?.later() }] });
    return () => withdraw("reminder");
  }, [id, text, offer, withdraw]);
}

const REPEATS: readonly (readonly [Task["repeat"], string])[] = [["", "Once"], ["daily", "Every day"], ["weekdays", "Weekdays"], ["weekly", "Every week"]];

function Act({ about }: { about: About }) {
  const r = useReader(), api = r.api!, ai = useAiHelp(), { doc, settings, setSheet } = r;
  const list = api.highlights, [scope, setScope] = useState<Scope>(about.scope);
  const marks = useMemo(() => fromMarks(api, list, (h) => meaningOf(h.color, settings.meanings) === "action"), [api, list, settings.meanings]);
  const found = useMemo(() => fromPart(api, about.part, list), [api, about.part, list]);

  // The AI's suggestions, kept with the item: there again without asking, also without a connection.
  const task = useAiTask<Suggestion[]>(), lang = doc.lang || "";
  const of = scope === "marks" ? list.filter((h) => h._pos) : about.part, request = asking(ai, doc.id, api, of);
  const near = scope === "marks" ? 0 : about.part.start;
  const asked = useRef(request);
  asked.current = request;
  const { set, reset } = task;
  useEffect(() => {
    let live = true;
    reset();
    const spot = asked.current?.spot;
    if (spot) void known({ ...spot, kind: "actions" }, readData("actions")).then((old) => { if (live && old) set(placed(api, old.data, near, list), old.by); }, () => {});
    return () => { live = false; };
  }, [scope, request?.spot.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const suggest = () => {
    // The suggestions take the list's place, and an open form with it.
    if (!request || !leave()) return;
    setOpen("");
    void task.run(async (signal) => {
      const { data, by } = await askOnce("actions", request.spot, { ...request.ask, signal });
      return { data: placed(api, data, near, list), by };
    });
  };

  const tasks = useLive(() => listTasks(doc.id).catch(() => []), [doc.id], null as Task[] | null);
  const places = useLive(() => placesOf(tasks ?? []).catch(() => new Map()), [tasks], new Map());
  const [open, setOpen] = useState(""), [mine, setMine] = useState<ReadonlyMap<string, string>>(new Map()), [error, setError] = useState("");

  // A form with words in it of the person's own is not thrown away without asking.
  const typed = useRef<(() => void) | null>(null), onTyped = useCallback<OnTyped>((forget) => { typed.current = forget; }, []);
  const leave = () => { if (!mayLose(!!typed.current)) return false; typed.current?.(); typed.current = null; return true; };
  useAsksToLeave(() => !!typed.current, (hash) => { const to = parseHash(hash); return to.name === "read" && to.id === doc.id; }, () => typed.current?.());
  const written = task.state === "done" ? task.data : null, shown = written ?? (scope === "marks" ? marks : found);
  const added = (s: Suggestion) => tasks?.find((t) => t.id === mine.get(s.key)) ?? addedFor(s, tasks ?? [], places, shown, lang);
  const anyAdded = !!tasks && shown.some(added);

  const failed = (e: unknown) => setError(`That couldn’t be saved. ${(e as Error).message}`);
  const add = async (s: Suggestion, text: string, repeat: Task["repeat"]) => {
    setError("");
    try {
      // A habit has its first day written down, so that a weekly one keeps its weekday wherever it is looked at.
      const made = await addTask({ docId: doc.id, highlightId: s.highlightId, text, repeat, due: repeat ? dayMark(Date.now()) : 0 });
      // Several sentences can share one highlight: the place says which of them this was made from.
      await keepPlace(doc.id, made.id, { offset: s.start, snippet: s.words });
      setMine((m) => new Map(m).set(s.key, made.id));
      setOpen("");
    } catch (e) { failed(e); }
  };
  const change = async (t: Task, s: Suggestion, text: string, repeat: Task["repeat"]) => {
    setError("");
    try { await updateTask(t.id, { text, repeat, ...changeRepeat(t, repeat, Date.now()) }); setMine((m) => new Map(m).set(s.key, t.id)); setOpen(""); } catch (e) { failed(e); }
  };
  const remove = async (t: Task) => {
    setError("");
    try { await removeTask(t.id); r.toast("Action removed", false, { label: "Undo", run: () => { void updateTask(t.id, {}).catch(() => {}); } }); } catch (e) { failed(e); }
  };
  /** To its place in the text, out of everything that lies over it. */
  const show = (s: Suggestion) => {
    if (!leave()) return;
    if (r.window) setSheet(null);
    setSheet(null);
    if (r.panel.placement === "sheet") r.panel.close();
    api.goTo(s.start);
    api.revealRange(s.start, s.end);
  };

  const partName = about.asked ? "What you just read" : "This part";
  const askButton = ai.ready && request && task.state === "idle" && (
    <button type="button" className={`rx-btn ${shown.length ? "" : "is-main"}`} onClick={suggest}><Icon name="sparkles" />Suggest actions with AI</button>
  );
  return (
    <Sheet
      id="act" title="What can I do with this?" className="ra" mayClose={open ? leave : undefined}
      lead={scope === "marks" ? "From what you marked" : about.part.name ? `From “${about.part.name}”` : about.asked ? "From what you just read" : "From the part you’re reading"}
      footer={anyAdded ? <><a className="rx-btn is-quiet" href={hrefFor.actions()}>See all your actions</a><button type="button" className="rx-btn is-main" onClick={() => { if (leave()) setSheet(null); }}>Done</button></> : undefined}
    >
      {marks.length > 0 && <Seg name="Where to look" value={scope} options={[["part", partName], ["marks", "My highlights"]]} onPick={(v) => { if (!leave()) return; setScope(v); setOpen(""); }} />}
      {task.state === "asking" && <AiWait onStop={task.stop}>Looking for things to do…</AiWait>}
      {task.state === "failed" && <AiProblem error={task.error} onRetry={suggest} />}
      {tasks && shown.length > 0 && (
        <ul className="ra-list">
          {shown.map((s) => <Card key={s.key} docId={doc.id} s={s} lang={doc.lang} made={added(s)} open={open === s.key} draft={draftFor(s, lang)}
            onOpen={(v) => { if (leave()) setOpen(v ? s.key : ""); }} onTyped={onTyped} onAdd={(text, repeat) => void add(s, text, repeat)} onChange={(t, text, repeat) => void change(t, s, text, repeat)} onRemove={(t) => void remove(t)} onShow={() => show(s)} />)}
        </ul>
      )}
      {tasks && !shown.length && task.state !== "asking" && (
        <p className="ra-none">{written ? "The AI found no advice to act on here either." : scope === "marks" ? "Nothing you marked reads like advice at first sight." : "Nothing here reads like advice at first sight."} To make an action of your own, select some words and choose “Action”.</p>
      )}
      {error && <p className="rx-error" role="alert">{error}</p>}
      {askButton && <div className="ra-ask">{askButton}</div>}
      {written && task.state === "done" && <AiBy by={task.by} />}
      {task.state === "idle" && !ai.ready && <WithoutAi ai={ai} adds="Paperdesk can also word the suggestions for you" />}
      {task.state === "idle" && ai.ready && !request && scope === "part" && <p className="rx-note">Your settings send only words you pick, so this comes from the text itself. <a href={hrefFor.settings("privacy")}>Change that</a></p>}
    </Sheet>
  );
}

/** Hears whether a form holds words of the person's own: how to forget them, or null. */
type OnTyped = (forget: (() => void) | null) => void;
interface CardProps {
  docId: string;
  s: Suggestion;
  lang?: string;
  draft: string;
  made?: Task;
  open: boolean;
  onOpen(v: boolean): void;
  onAdd(text: string, repeat: Task["repeat"]): void;
  onChange(t: Task, text: string, repeat: Task["repeat"]): void;
  onRemove(t: Task): void;
  onShow(): void;
  onTyped: OnTyped;
}
/** One suggestion: the AI's words with its reason and a choice of how often, or the sentence as it stands in the text. */
function Card({ docId, s, lang, draft, made, open, onOpen, onAdd, onChange, onRemove, onShow, onTyped }: CardProps) {
  const [repeat, setRepeat] = useState(s.repeat), row = useRef<HTMLLIElement>(null), was = useRef(open);
  // What had the focus goes away when the form opens or closes: it moves on to what took its place.
  useEffect(() => {
    if (was.current === open) return;
    was.current = open;
    row.current?.querySelector<HTMLElement>(open ? "textarea" : "[data-back]")?.focus({ preventScroll: open ? false : true });
  }, [open]);
  const show = <button type="button" className="ra-show" onClick={onShow} aria-label={`Show in text: ${s.words.slice(0, 80)}`}>Show in text</button>;
  return (
    <li ref={row} className={made ? "is-added" : undefined}>
      {s.text ? <p className="ra-do" lang={lang}>{made?.text ?? s.text}</p> : <p className="ra-words" lang={lang}>{s.words}</p>}
      {s.why && !made && <p className="ra-why">{s.why}</p>}
      {made && !s.text && <p className="ra-do" lang={lang}>{made.text}</p>}
      {open ? (
        <Form kept={`${docId}:action:${s.key}`} draft={made?.text ?? draft} repeat={made?.repeat ?? repeat} isNew={!made} onTyped={onTyped} onSave={(text, rep) => (made ? onChange(made, text, rep) : onAdd(text, rep))} onCancel={() => onOpen(false)} />
      ) : (
        <div className="ra-acts">
          {made ? (
            <>
              <span className="ra-in" role="status"><Icon name="check" />In your actions{made.repeat && `, ${REPEATS.find(([v]) => v === made.repeat)![1].toLowerCase()}`}</span>
              <button type="button" className="rx-btn is-quiet" data-back onClick={() => onOpen(true)}>Change</button>
              <button type="button" className="rx-btn is-quiet" onClick={() => onRemove(made)}>Remove</button>
            </>
          ) : s.text ? (
            <>
              <select className="rx-field ra-often" aria-label="How often" value={repeat} onChange={(e) => setRepeat(e.target.value as Task["repeat"])}>
                {REPEATS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </select>
              <button type="button" className="rx-btn" data-back onClick={() => onAdd(s.text, repeat)} aria-label={`Add: ${s.text}`}><Icon name="plus" />Add</button>
              {show}
            </>
          ) : (
            <>
              <button type="button" className="rx-btn" data-back onClick={() => onOpen(true)}>Make this an action</button>
              {show}
            </>
          )}
        </div>
      )}
    </li>
  );
}

/** The action in the person's own words, with how often and, for a new one, when. */
function Form({ kept, draft, repeat: was, isNew, onSave, onCancel, onTyped }: { kept: string; draft: string; repeat: Task["repeat"]; isNew: boolean; onSave(text: string, repeat: Task["repeat"]): void; onCancel(): void; onTyped: OnTyped }) {
  const [text, setText, forgetText] = useTyped(`${kept}:text`, draft), [repeat, setRepeat] = useState(was), [cue, setCue, forgetCue] = useTyped(`${kept}:cue`, "");
  // What it opened with: only what was changed from that is asked about, and kept.
  const [first] = useState(() => ({ draft, was })), typed = text !== first.draft || repeat !== first.was || cue !== "";
  const forget = useCallback(() => { forgetText(); forgetCue(); }, [forgetText, forgetCue]);
  useEffect(() => { onTyped(typed ? forget : null); return () => onTyped(null); }, [typed, onTyped, forget]);
  const ready = !!text.trim(), save = () => { if (ready) { forget(); onSave(withCue(text, cue), repeat); } };
  return (
    <form className="ra-form" onSubmit={(e) => { e.preventDefault(); save(); }} onKeyDown={(e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
      else if (e.key === "Escape") { e.stopPropagation(); onCancel(); }
    }}>
      <label><span>What will you do?</span><textarea className="rx-field" rows={2} value={text} onChange={(e) => setText(e.target.value)} /></label>
      {isVague(text) && <p className="ra-hint" role="status">{VAGUE_HINT}</p>}
      {isNew && <label><span>When? <small>If you like</small></span><input className="rx-field" value={cue} placeholder="After breakfast" onChange={(e) => setCue(e.target.value)} /></label>}
      <div className="af-picks" role="group" aria-label="How often">
        {REPEATS.map(([v, label]) => <button key={v} type="button" aria-pressed={repeat === v} onClick={() => setRepeat(v)}>{label}</button>)}
      </div>
      <div className="ra-acts">
        <button type="submit" className="rx-btn is-main" disabled={!ready}>{isNew ? "Add" : "Save"}</button>
        <button type="button" className="rx-btn is-quiet" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
