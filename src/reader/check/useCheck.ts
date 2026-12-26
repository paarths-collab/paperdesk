// One check from beginning to end: what it is about, the three steps (in your own words, the main points, questions) or
// the flashcards that are due, and what is kept on the way. Explaining it back is the first step taken seriously:
// with AI the explanation is compared with the text (teach/), without it the main points follow. Window.tsx shows it.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Visit } from "../../lib/presets";
import { hideGap } from "../../lib/recall";
import { gradeCard, listCards, undoGrade, updateCard } from "../../lib/study";
import { asWritten, levelOf } from "../../lib/teach";
import { todays } from "../../ui/practice/sitting";
import type { Grade } from "../../lib/types";
import { messageFor } from "../../ui/errors";
import { useAiTask } from "../../ui/AiTask";
import { useAiHelp } from "../aiHelp";
import { useReader } from "../reader";
import { unitsOf } from "../units";
import { cameUp, gapAsks, nothing, pointAsks, type Ask } from "./asks";
import { choicesFor, type PartKind, type Spot } from "./part";
import { askNow, isOver, missedIn, newRound, stepBack, withAnswer, without, type Answer, type Round } from "./round";
import { comeBack, earlier, keepDraft, keepWords, type Attempt, type Draft, type Undo } from "./save";
import { compare, type Compared } from "./teach/compare";
import { askFor, keptAsks, mayAsk } from "./written";

/** What was asked for when the window opened. */
export interface Opening {
  n: number;
  spot: Spot;
  /** What to begin with: the flashcards that are due, questions, explaining it back, or (when it doesn't say) one's own words. */
  ask: "due" | "questions" | "teach" | "";
  /** Nothing special was asked for, so the mood of this visit may decide. */
  open: boolean;
}
/** What is remembered from one check to the next, while the item is open. */
export interface Memory {
  /** The visit whose mood has had its beginning already. */
  visit: Visit | null;
  /** What someone was writing when the window was closed, and about which words. It is there again when they come back to those. */
  draft: Draft | null;
  /** Goes back to the question from a passage, while there is one to go back to. */
  back: (() => void) | null;
}
/** Where a check is. "round" shows the round, and how it went once it is over. */
export type Step = "" | "fresh" | "little" | "none-due" | "words" | "writing" | "round" | "compared";

/** Questions in one go, and flashcards in one go: short enough to begin with. */
const QUESTIONS = 4, CARDS = 10;

export function useCheck({ spot, ask, open }: Opening, memory: { current: Memory }) {
  const r = useReader(), ai = useAiHelp(), { doc, toast, panel } = r, api = r.api!, { lang } = unitsOf(api);
  const [choices] = useState(() => choicesFor(r, spot));
  const [was] = useState(() => { const d = memory.current.draft; return d && choices.some((c) => c.kind === d.kind && c.start < d.end && d.start < c.end) ? d : null; });
  const [kind, setKind] = useState<PartKind | undefined>(was && open && !spot.picked ? was.kind : choices[0]?.kind);
  const part = useMemo(() => choices.find((c) => c.kind === kind)?.make() ?? null, [choices, kind]);
  const [step, setStep] = useState<Step>(""), [round, setRound] = useState<Round | null>(null);
  const [mine, setMine] = useState<Partial<Record<PartKind, string>>>(was ? { [was.kind]: was.text } : {}); // what was written, for each part
  const [more, setMore] = useState(0); // flashcards that wait for another go
  const [note, setNote] = useState(""), [wanted, setWanted] = useState<"quiz" | "digest" | "teachback">("quiz");
  const [teaching, setTeaching] = useState(ask === "teach"), [compared, setCompared] = useState<Compared | null>(null);
  const [last, setLast] = useState<Attempt | null>(null); // the explanation before this one
  const [brought, setBrought] = useState<{ says: string; n: number; undo: Undo[] } | null>(null); // missed ideas added as flashcards
  const [noted, setNoted] = useState(false);
  const task = useAiTask<Ask[]>(), judging = useAiTask<Compared>();
  const before = useRef(nothing()), kept = useRef<typeof mine>({}), since = useRef(was?.since ?? Date.now());
  const busy = useRef(false), told = useRef(0), live = useRef(round), rated = useRef<Round["asks"] | null>(null), typed = useRef(false);
  live.current = round;
  useLayoutEffect(() => { busy.current = false; }, [round]);

  /** Tells the other parts how it went, once the round is left: until then an answer may be a slip that is taken back. */
  const tell = useRef(() => {});
  tell.current = () => {
    const answers = live.current?.answers ?? [];
    for (const a of answers.slice(told.current)) r.emit("answered", { right: a.right, ...(part?.title && live.current?.kind !== "due" ? { section: part.title } : {}) });
    told.current = answers.length;
    // How well they followed comes only from what they ticked off themselves.
    const all = live.current;
    if (!teaching || all?.kind !== "points" || !isOver(all) || rated.current === all.asks) return;
    rated.current = all.asks;
    const level = levelOf(all.asks.length - missedIn(all).length, all.asks.length);
    if (level) r.emit("understood", { level });
  };
  const over = !!round && isOver(round);

  const failed = (what: string) => (e: unknown) => { toast(`Couldn’t ${what}. ${messageFor(e)}`, true); };
  const written = ((part && mine[part.kind]) ?? "").trim();
  /** What was written is kept, whatever comes next: the points, questions, another part, or nothing more. */
  const keepMine = () => {
    if (!part || !written || kept.current[part.kind] === written) return;
    kept.current[part.kind] = written;
    keepWords(doc.id, part, written, since.current).catch(failed("keep what you wrote"));
  };
  /** What is in the field and not yet looked at: it must be there again after closing, or after the app is gone. */
  const draft = (): Draft | null => (part && written && (step === "words" || step === "writing") ? { kind: part.kind, start: part.start, end: part.end, text: written, since: since.current } : null);
  const saveDraft = useRef(() => {});
  saveDraft.current = () => { if (typed.current) keepDraft(doc.id, draft()).catch(() => {}); };
  useEffect(() => {
    const t = setTimeout(() => saveDraft.current(), 500);
    return () => clearTimeout(t);
  }, [written, step]);
  useEffect(() => {
    const hidden = () => { if (document.visibilityState === "hidden") saveDraft.current(); };
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  }, []);
  const leave = useRef(() => {});
  leave.current = () => { tell.current(); keepMine(); saveDraft.current(); memory.current.draft = draft(); };
  useLayoutEffect(() => () => leave.current(), []); // (while the other parts still listen, also when the item is closed)

  /** Once an explanation has been counted, the count is kept with it, so that the next one can be compared. */
  useEffect(() => {
    if (!teaching || !over || !part || !written || round.kind !== "points") return;
    keepWords(doc.id, part, written, since.current, { had: round.asks.length - missedIn(round).length, of: round.asks.length }).catch(() => {});
  }, [over, round?.answers]); // eslint-disable-line react-hooks/exhaustive-deps

  const begin = (what: Round["kind"], asks: Ask[], onceMore = false) => {
    tell.current();
    told.current = 0;
    cameUp(before.current, asks);
    setRound(asks.length ? { ...newRound(what, asks), onceMore } : null);
    setStep(asks.length ? "round" : "little");
  };

  // ── The flashcards that are due ──
  const cards = useCallback(async () => {
    // What is left of today's share, as in Practice (all cards: what was answered elsewhere today counts too).
    const all = todays(await listCards(), r.settings.recall.perDay, Date.now(), { docId: doc.id }).cards, now = all.slice(0, CARDS);
    setMore(all.length - now.length);
    return now.map((card): Ask => ({ card, at: null }));
  }, [doc.id, r.settings.recall.perDay]);
  const askCards = async () => { const list = await cards().catch(() => []); if (list.length) begin("due", list); else setStep("none-due"); };

  // ── Questions ──
  /** These, and more from the text itself (without AI) when they are too few. */
  const fill = (some: Ask[]) => [...some, ...(some.length < QUESTIONS && part ? gapAsks(api, doc.id, part, before.current, QUESTIONS - some.length) : [])];
  const gaps = (some: Ask[] = []) => begin("questions", fill(some));
  const write = async (what: "quiz" | "digest") => {
    if (!part) return undefined;
    setWanted(what); setStep("writing");
    return task.run((signal) => askFor(what, ai, part, doc.id, lang, signal, what === "quiz" ? [...before.current.questions].map((front) => hideGap(front).split("\n- ")[0]) : []));
  };
  /** Kept questions first: they cost nothing and are there offline. `others` asks for new ones. */
  const questions = async (others = false) => {
    if (!part) return;
    keepMine();
    setNote("");
    const old = await keptAsks("quiz", part, doc.id, lang).catch(() => []), fresh = old.filter((q) => !before.current.questions.has(q.card.front));
    const ready = (fresh.length ? fresh : others ? [] : old).slice(0, QUESTIONS);
    if (ready.length > 2 && !(others && mayAsk(ai, part))) return begin("questions", ready);
    if (!mayAsk(ai, part)) return gaps(ready);
    const got = await write("quiz");
    if (!got) return;
    if (!got.data.length) setNote("The AI’s questions didn’t fit the text, so these come from the text itself.");
    if (got.data.length) begin("questions", got.data.slice(0, QUESTIONS)); else gaps(ready);
  };

  // ── The main points ──
  const points = async () => {
    if (!part) return;
    keepMine();
    task.reset(); judging.reset();
    if (teaching) setLast(await earlier(doc.id, part, since.current).catch(() => null));
    const old = await keptAsks("digest", part, doc.id, lang).catch(() => []);
    setCompared(null); // only now: until here the window may still be showing what was compared
    begin("points", old.length ? old : pointAsks(api, doc.id, part, before.current));
  };
  const sumUp = async () => {
    const there = live.current, got = await write("digest");
    if (!got) return;
    if (got.data.length) return begin("points", got.data);
    setNote("The AI’s points didn’t fit the text, so these are the text’s own.");
    setStep(there ? "round" : "words");
  };

  // ── Explaining it back ──
  const aiCompares = !!part && mayAsk(ai, part);
  /** "How did I do?": the AI compares, or else the main points follow. */
  const explain = async () => {
    if (!part || !written) return;
    if (!aiCompares) return points();
    keepMine();
    setNote(""); setBrought(null); setNoted(false);
    setLast(await earlier(doc.id, part, since.current).catch(() => null));
    setWanted("teachback"); setStep("writing");
    const got = await judging.run((signal) => compare(ai, part, doc.id, lang, written, signal));
    if (!got) return;
    const { got: had, missing, mistaken } = got.data, of = had.length + missing.length + mistaken.length, section = part.title ? { section: part.title } : {};
    had.forEach(() => r.emit("answered", { right: true, ...section }));
    for (let i = had.length; i < of; i++) r.emit("answered", { right: false, ...section });
    const level = levelOf(had.length, of);
    if (level) r.emit("understood", { level });
    keepWords(doc.id, part, written, since.current, { had: had.length, of }).catch(failed("keep what you wrote"));
    setCompared(got.data);
    setStep("compared");
  };
  const clear = () => { judging.reset(); setCompared(null); setBrought(null); setNoted(false); setRound(null); setNote(""); told.current = 0; };
  /** From an empty field; the one just said stands beside it. */
  const again = () => {
    if (!kind) return;
    tell.current();
    if (written) setLast({ text: written, ...(compared ? { had: compared.got.length, of: compared.got.length + compared.missing.length + compared.mistaken.length } : round ? { had: round.asks.length - missedIn(round).length, of: round.asks.length } : {}) });
    since.current = Date.now(); kept.current = {};
    typed.current = true;
    setMine((m) => ({ ...m, [kind]: "" }));
    clear();
    setStep("words");
  };
  /** After an ordinary check: the same words, taken further. */
  const teach = () => { tell.current(); clear(); setTeaching(true); setStep("words"); };
  /** What was missed comes back tomorrow, the same way as in a round. */
  const bring = () => save(async () => {
    const undo: Undo[] = [];
    for (const { ask } of compared ? [...compared.missing, ...compared.mistaken] : []) {
      const back = await comeBack(doc.id, ask);
      if (back) undo.push(back);
    }
    const n = undo.length;
    setBrought({ undo, n, says: n > 1 ? `${n} flashcards. They come back tomorrow.` : n ? "One flashcard. It comes back tomorrow." : "You have these already, and paused them." });
    busy.current = false;
    return undefined;
  });
  const unbring = () => save(async () => {
    for (const back of brought?.undo ?? []) await back();
    setBrought(null);
    busy.current = false;
    return undefined;
  });
  const keepInNotepad = () => {
    if (noted || !written) return;
    const what = teaching ? "My explanation of" : "What I remember of", name = (part?.name ?? "").replace(/^\p{Lu}/u, (l) => l.toLowerCase());
    // (In Markdown a single line break would only be a space.)
    void panel.clip(`**${what} ${name}**\n\n${asWritten(written)}`).then(() => setNoted(true), () => toast("Couldn’t add it to the notepad", true));
  };
  /** Under “How did I do?”: what is sent, or why they compare it themselves. */
  const sends = aiCompares ? "Your explanation and this part of the text are sent."
    : doc.noAi && ai.away ? "You keep this item away from AI, so you compare it yourself."
    : ai.ready ? "Your settings send only words you select, so you compare it yourself." : "";

  // ── Answers ──
  /** One at a time, so a second tap never counts for the next one. */
  const save = async (fn: () => Promise<Round | undefined>) => {
    if (busy.current) return;
    busy.current = true;
    const next = await fn().catch((e) => { failed("save that")(e); return undefined; });
    if (next) setRound(next); else busy.current = false;
  };
  const answer = (right: boolean) => save(async () => {
    const at = round && askNow(round);
    if (!at) return undefined;
    const a: Answer = { right, tried: round.tried, undo: null };
    // When it can't be saved, the check goes on: only the card for tomorrow is missing.
    if (!right) { a.undo = await comeBack(doc.id, at).catch((e) => { failed("keep it for tomorrow")(e); return null; }); if (a.undo) a.back = "tomorrow"; }
    return withAnswer(round, a);
  });
  const grade = (g: Grade) => save(async () => {
    const at = round && askNow(round);
    if (!at) return undefined;
    const done = await gradeCard(at.card.id, g, Date.now(), r.settings.recall.plan);
    if (!done) {
      toast("That card was removed, so it doesn’t count.");
      const rest = without(round);
      if (rest.asks.length) return rest;
      setStep("none-due");
      return undefined;
    }
    return withAnswer(round, { right: g !== "again", tried: round.tried, undo: () => undoGrade(done.before), card: done.after });
  });
  const undo = () => save(async () => {
    const last = round?.answers.at(-1);
    if (!round || !last) return undefined;
    await last.undo?.();
    return stepBack(round);
  });
  /** Nothing comes back tomorrow after all. */
  const dontBring = () => save(async () => {
    if (!round) return undefined;
    for (const a of round.answers) await (a.back ? a.undo?.() : undefined);
    return { ...round, answers: round.answers.map((a) => (a.back ? { ...a, back: "never", undo: null } : a)) };
  });

  const first = (k: PartKind): Step => (spot.fresh && k === "here" ? "fresh" : "words");
  // Where it begins. The mood is looked at here, not when the command came: it is set in the same moment.
  useEffect(() => {
    let on = true;
    void (async () => {
      const visit = r.visit, revising = open && visit?.preset.start === "recall" && memory.current.visit !== visit, start = kind ? (was?.kind === kind ? "words" : first(kind)) : "little";
      if (ask === "due" || (revising && ask !== "teach")) {
        const list = await cards().catch(() => []);
        if (!on) return;
        if (revising) memory.current.visit = visit;
        if (list.length) return begin("due", list);
        if (ask === "due") return setStep("none-due");
        const marks = choices.find((c) => c.kind === "marks")?.make(), old = marks ? await keptAsks("quiz", marks, doc.id, lang).catch(() => []) : [];
        if (!on) return;
        const asks = marks ? [...old.slice(0, QUESTIONS), ...gapAsks(api, doc.id, marks)].slice(0, QUESTIONS) : [];
        if (asks.length) { setKind("marks"); return begin("questions", asks); }
      }
      // "Answer a few questions" isn't a question to the AI: kept ones, and the text's own.
      if (ask === "questions" && part && start === "words") {
        const old = await keptAsks("quiz", part, doc.id, lang).catch(() => []), asks = fill(old.slice(0, QUESTIONS));
        if (!on) return;
        if (asks.length) return begin("questions", asks);
      }
      setStep(start);
    })();
    return () => { on = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Asks about another part: from the start. */
  const choose = (k: PartKind) => { tell.current(); keepMine(); task.reset(); clear(); setLast(null); setKind(k); setStep(first(k)); };

  return {
    choices, part, step, round, over, note, more, lang, wanted, task: wanted === "teachback" ? judging : task,
    teaching, compared, last, brought, noted, sends, aiCompares, explain, again, teach, bring, unbring, keepInNotepad,
    mine: (kind && mine[kind]) ?? "",
    write: (text: string | ((now: string) => string)) => { typed.current = true; if (kind) setMine((m) => ({ ...m, [kind]: typeof text === "string" ? text : text(m[kind] ?? "") })); },
    mayAsk: !!part && mayAsk(ai, part), choose, points, sumUp, questions, gaps: () => gaps(), askCards, answer, grade, undo, dontBring,
    askMissed: () => { if (round) begin("due", round.answers.flatMap((a) => (!a.right && a.card ? [{ card: a.card, at: null }] : [])), true); },
    show: (tried?: string[]) => setRound((x) => x && { ...x, shown: true, tried: tried ?? x.tried }),
    setTried: (tried: string[]) => setRound((x) => x && { ...x, tried }),
    /** Goes on where it was, when a request to the AI is stopped or failed. */
    goOn: () => { task.reset(); judging.reset(); setStep(round ? "round" : "words"); },
    /** Is there anything in the text that wasn't asked yet? */
    others: () => !!part && gapAsks(api, doc.id, part, before.current, 1).some((q) => !before.current.questions.has(q.card.front)),
    retry: () => (wanted === "digest" ? sumUp() : wanted === "teachback" ? explain() : questions(true)),
    /** Keeps the answer someone writes on a card that has none. */
    keepAnswer: (back: string) => save(async () => {
      const at = round && askNow(round);
      if (!at) return undefined;
      const card = await updateCard(at.card.id, { back });
      return { ...round, asks: round.asks.map((q) => (q === at ? { ...q, card } : q)) };
    }),
  };
}
export type Check = ReturnType<typeof useCheck>;
