// What happens after highlighting. Marking a passage helps little by itself; being asked about it later does. So a
// highlight becomes what its colour stands for (effects.ts), and selected words can be made into a flashcard, an
// action or a word to learn by hand (the three sheets). The list of highlights shows what came of each one.
import { useRef, useState } from "react";
import { fillGap } from "../../lib/recall";
import { listCards, listTasks } from "../../lib/study";
import type { Highlight } from "../../lib/types";
import type { Anchor } from "../kit";
import { lookingAt, passageHere } from "../passage";
import { useCommand, usePassageAction, useReader, useReaderEvent, type CommandArg } from "../reader";
import { CardSheet } from "./CardSheet";
import { DefineSheet } from "./DefineSheet";
import { findWord } from "./define";
import { useEffects } from "./effects";
import { useMarksOnPage } from "./hide";
import { useMetWords } from "./met";
import { isPhrase, passageAt, passageOf, plainPassage, type Passage } from "./make";
import { madeFrom, type Made } from "./made";
import type { Subject } from "./subject";
import { TaskSheet } from "./TaskSheet";
import { Walk } from "./Walk";
import { AtOnce } from "./AtOnce";
import "./after.css";

type What = "card" | "task" | "define";

export function AfterHighlight() {
  const r = useReader(), { api, doc, setSheet, sheet } = r;
  const [about, setAbout] = useState<Subject | null>(null), count = useRef(0);
  const open = (what: What, p: Passage, h: Highlight | null, made: Made = {}) => { setAbout({ n: ++count.current, p, h, ...made }); setSheet(what); };
  useEffects(open);
  useMarksOnPage();
  useMetWords();

  /** Opens a sheet about a passage: with what was made of it before, if it is a highlight that led somewhere. */
  const begin = async (what: What, p: Passage, h: Highlight | null) => {
    // A long passage has no entry in a dictionary; explaining it is what helps.
    if (what === "define" && !isPhrase(p) && r.run("explain", { offset: p.start, end: p.end })) return;
    const { cards, tasks } = h ? await madeFrom(h).catch(() => ({ cards: [], tasks: [] })) : { cards: [], tasks: [] };
    const words = cards.filter((c) => c.kind === "word"), others = cards.filter((c) => c.kind !== "word");
    open(what, p, h, what === "task" ? { task: tasks[0] } : { card: what === "define" ? words[0] : others[0] ?? words[0] });
  };
  const press = (what: What) => (a: Anchor, h: Highlight | null) => { if (api) void begin(what, h ? passageOf(api, h) : passageAt(api, a.start, a.end), h); };
  usePassageAction({ id: "card", label: "Flashcard", icon: "cards", title: "Make a flashcard", more: true, run: press("card") }, 20);
  usePassageAction({ id: "task", label: "Action", icon: "task", title: "Make it something to do", more: true, run: press("task") }, 21);
  usePassageAction({ id: "define", label: "Look up", icon: "book", title: "Look up what it means", more: true, run: press("define") }, 22);

  // The same without selected words: the sentence being read, or a word to type.
  const command = (what: What) => (arg: CommandArg) => {
    if (!api) return false;
    if (what === "define" && arg.offset === undefined) { open(what, arg.text ? findWord(api, arg.text, lookingAt(r)) : plainPassage(""), null); return; }
    const here = passageHere(r, arg, "sentence");
    if (!here) return false;
    void begin(what, passageAt(api, here.start, here.end), null);
  };
  useCommand("card", command("card"));
  useCommand("task", command("task"));
  useCommand("define", command("define"));

  // Pressed in the list of highlights.
  const passageFor = (highlightId: string, words: string) => {
    const h = r.list.find((x) => x.id === highlightId) ?? null;
    return { h, p: h && api ? passageOf(api, h) : plainPassage(words) };
  };
  useReaderEvent("made", (row) => {
    void (async () => {
      const card = row.card && (await listCards(doc.id)).find((c) => c.id === row.card), task = row.task && (await listTasks(doc.id)).find((t) => t.id === row.task);
      if (card) { const { h, p } = passageFor(card.highlightId, card.context || fillGap(card.front)); open("card", p, h, { card }); }
      else if (task) { const { h, p } = passageFor(task.highlightId, task.text); open("task", p, h, { task }); }
    })().catch(() => {});
  });

  return (
    <>
      <Walk />
      <AtOnce />
      {about && sheet === "card" && <CardSheet key={about.n} about={about} onLookUp={() => open("define", about.p, about.h, { card: about.card })} />}
      {about && sheet === "task" && <TaskSheet key={about.n} about={about} />}
      {about && sheet === "define" && <DefineSheet key={about.n} about={about} onEdit={(card) => open("card", about.p, about.h, { card })} />}
    </>
  );
}
