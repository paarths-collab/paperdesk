// What happens after highlighting. A new highlight does what its colour means: a flashcard, an action, a word to
// learn, an offer to explain. It is said in one short line and never asks anything first. When the highlight goes, or
// gets another meaning, what it made goes too, unless somebody has worked with it. Only what the person does here and
// now counts: highlights that were there before, came from another device or come back with Undo start nothing new.
import { useEffect, useRef } from "react";
import { meaningOf } from "../../lib/meanings";
import type { Highlight, MeaningId } from "../../lib/types";
import { useAiHelp } from "../aiHelp";
import type { KitEvents } from "../kit";
import { useKitEvent, useReader, useReaderEvent } from "../reader";
import { knownMeaning } from "./define";
import { hideMarks, marksHidden } from "./hide";
import { bringBack, keepIt, make, rowIds, takeBack, type Made, type Outcome } from "./made";
import { highlightStored, whenStored } from "../highlightSaves";
import { passageOf, type Passage } from "./make";
import { stillNew } from "./said";

type Thing = "card" | "word" | "task";
const thingOf = ({ card, task }: Made): Thing | null => (card ? (card.kind === "word" ? "word" : "card") : task ? "task" : null);
const NAME: Record<Thing, string> = { card: "a flashcard", word: "a word card", task: "an action" };
const DONE: Record<Thing, string> = { card: "Flashcard made", word: "Added to your words", task: "Added to your actions" };
const NOTED: Record<Thing, string> = { card: "Note saved, flashcard made", word: "Note saved, added to your words", task: "Note saved, added to your actions" };
const GONE: Record<Thing, string> = { card: "Flashcard removed", word: "Word card removed", task: "Action removed" };
const KEPT: Record<Thing, string> = { card: "Its flashcard is still there", word: "Its word card is still there", task: "Its action is still there" };
const changed = (from: Thing, to: Thing) => { const was = NAME[from].replace(/^an? /, ""); return `${was[0].toUpperCase()}${was.slice(1)} changed to ${NAME[to]}`; };

const OFFER = "after-explain";
/** Someone who waves the offer away twice doesn't want it now. */
const ENOUGH = 2;

export type OpenMade = (sheet: "card" | "task" | "define", p: Passage, h: Highlight, made: Made) => void;

export function useEffects(open: OpenMade): void {
  const r = useReader(), ai = useAiHelp(), latest = useRef({ r, ai, open });
  latest.current = { r, ai, open };
  // In this visit: highlights that went, and what went with them, so that Undo and Redo can bring it back.
  const gone = useRef(new Set<string>()), taken = useRef(new Map<string, Made>()), work = useRef(Promise.resolve());
  const offered = useRef(""), helped = useRef(new Set<string>()), waved = useRef(0), live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const say = (msg: string, action?: { label: string; run(): void }, warn = false) => { if (live.current) latest.current.r.toast(msg, warn, action); };
  /** With the highlights out of sight, the only sign that something was highlighted is this line. */
  const sayNew = (msg: string, action?: { label: string; run(): void }) =>
    marksHidden() ? say(`${msg}. Highlights are hidden on the page.`, { label: "Show them", run: () => hideMarks(false) }) : say(msg, action);

  const take = async (h: Highlight): Promise<Made> => {
    const went = await takeBack(h);
    if (went.card) taken.current.set(went.card.id, { card: went.card });
    if (went.task) taken.current.set(went.task.id, { task: went.task });
    return went;
  };
  const giveBack = async (h: Highlight, does?: MeaningId) => {
    for (const id of rowIds(h, does)) {
      const row = taken.current.get(id);
      if (!row) continue;
      taken.current.delete(id);
      await bringBack(row);
    }
  };

  /** The meanings that make nothing: where the passage is kept, while that is still new to the person. */
  const quiet = (does: MeaningId | undefined, type: "add" | "update") => {
    if (does === "important" && stillNew(does)) sayNew(latest.current.r.api!.sections().length > 1 ? "Kept for this section’s summary" : "Kept for the summary");
    else if (does === "idea" && stillNew(does)) sayNew("Kept with your ideas");
    else if (type === "add" && marksHidden()) sayNew("Highlighted");
  };
  const offer = (h: Highlight) => {
    const { r } = latest.current;
    // It was marked from the explanation itself, was offered or explained before, or offers were waved away.
    if (r.sheet === "explain" || helped.current.has(h.id) || waved.current >= ENOUGH) return;
    offered.current = h.id;
    helped.current.add(h.id);
    r.offer({
      id: OFFER, icon: "help", text: "Shall I explain this?", detail: stillNew("confusing") ? "It’s kept to clear up later, either way." : undefined, seconds: 12,
      actions: [{ label: "Explain", run: () => explain(h) }],
      onDismiss: () => { waved.current++; },
    });
  };
  const explain = (h: Highlight) => {
    const { r } = latest.current, at = r.api?.get(h.id)?._pos;
    waved.current = 0;
    if (!at || !r.run("explain", { offset: at[0], end: at[1] })) say("Kept in Highlights, to clear up later");
  };

  const tell = (h: Highlight, p: Passage, went: Made, made: Outcome, noted: boolean) => {
    const now = thingOf(made), was = thingOf(went);
    if (!now) {
      if (was) say(GONE[was], { label: "Keep it", run: () => { taken.current.delete((went.card ?? went.task)!.id); void keepIt(went).then(() => say(KEPT[was]), () => {}); } });
      return;
    }
    const edit = { label: "Edit", run: () => latest.current.open(now === "task" ? "task" : "card", p, h, made) };
    const look = { label: latest.current.ai.ready ? "Look up" : "Add meaning", run: () => latest.current.open("define", p, h, made) };
    const action = now === "word" && !made.card!.back ? look : edit;
    if (made.had) say(now === "word" ? `“${made.card!.front}” is already in your words` : KEPT[now], action);
    else sayNew(was ? changed(was, now) : (noted ? NOTED : DONE)[now], action);
  };

  const onOp = ({ type, highlight: h, before, by }: KitEvents["op"]) => {
    const { r } = latest.current, api = r.api, does = meaningOf(h.color, r.settings.meanings);
    // A note, a tag, or another colour that means the same.
    if (type === "update" && does === meaningOf(before?.color ?? h.color, r.settings.meanings)) return;
    if (offered.current === h.id) r.withdraw(OFFER);
    const next = (job: () => Promise<void>) => { work.current = work.current.then(job).catch(() => {}); };
    if (type === "remove" || !api) { gone.current.add(h.id); next(async () => { await take(h); }); return; }
    if (by !== "you" || (type === "add" && gone.current.has(h.id))) {
      // Asked at once, while the save is under way: a highlight that is refused gets nothing back.
      const stored = highlightStored(h.id);
      next(async () => {
        if (type === "update") await take(h);
        if (await stored) await giveBack(h, does);
        else whenStored(h.id, () => next(() => giveBack(h, does)));
      });
      return;
    }

    const p = passageOf(api, h), makes = rowIds(h, does).length > 0;
    // Said at once: what a button says after highlighting ("Added to your notepad") may take its place.
    if (type === "add" && !makes && !h.note) quiet(does, type);
    if (does === "confusing") offer(h);
    // A highlight that isn't stored yet makes nothing: its card or action waits until it is.
    const job = async () => {
      const went = type === "update" ? await take(h).catch((): Made => ({})) : {};
      if (type === "update" && !makes && !thingOf(went)) quiet(does, type);
      try { tell(h, p, went, does && makes ? await make(h, does, p, r.doc.title, (q) => knownMeaning(h.docId, q)) : {}, type === "add" && !!h.note); }
      catch (e) { say(`The highlight is there, but ${NAME[does === "action" ? "task" : "card"]} couldn’t be made. ${e instanceof Error ? e.message : ""}`.trim(), undefined, true); }
    };
    next(async () => {
      if (await highlightStored(h.id)) await job();
      else whenStored(h.id, () => next(job));
    });
  };
  useKitEvent("op", onOp);
  // "Clear these up" explains each of them already.
  useReaderEvent("walk", ({ ids, clear }) => { if (clear) ids.forEach((id) => helped.current.add(id)); });
}
