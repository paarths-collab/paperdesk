// The main points of one part: what they marked as important first, then the points. Without AI those are the sentences
// that said the most, each a way back to its place; with AI, on request, a short summary, the points and the terms,
// kept with the item. Nothing from beyond what was read is in either.
import { passageWords } from "../../lib/highlightWords";
import { written } from "../formulas";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { PART_MAX, pieceAround } from "../../lib/aiContext";
import { digestKey, DIGEST, pointsMarkdown, type Digest, type DigestData } from "../../lib/digest";
import { keySentences } from "../../lib/gist";
import { meaningOf } from "../../lib/meanings";
import { askOnce, textKey } from "../../lib/once";
import { findQuote } from "../../lib/quotes";
import { fold, type Place } from "../../lib/search";
import { addCards, listCards, removeCard } from "../../lib/study";
import { AiBy, AiProblem, AiWait, useAiTask } from "../../ui/AiTask";
import { hrefFor } from "../../ui/router";
import type { AiHelp } from "../aiHelp";
import { useReader } from "../reader";
import { WithoutAi } from "../rescue/bits";
import { Icon } from "../shared";
import { Group, Sheet } from "../sheet";
import { unitsOf } from "../units";
import { useDigests } from "./kept";
import type { MainPointsProps } from "./MainPoints";
import { thisPart, type ThisPart } from "./part";

/** With less than this there is nothing to pick from. */
const FEWEST_LETTERS = 300;
/** A kept digest that stopped this much before where they are now is worth writing again. */
const OLDER = 1500;

export function PartPoints({ id, choice, moment, offset, ai, onLeave, onGo, onAway }: Omit<MainPointsProps, "id"> & { id: "recap" | "digest"; choice: ReactNode }) {
  const r = useReader(), { api, doc, settings, setSheet } = r;
  const part = useMemo(() => thisPart(api!, moment.at, doc.done ? api!.text().length : moment.upTo, offset), [api, doc.done, moment, offset]);
  // One made from the last pages only begins further on than the part does.
  const theirs = useDigests().filter((d) => d.start >= part.start && d.end <= part.end + 2);
  // The one that goes furthest; of two that stop at the same place, the one of the whole part.
  const kept = theirs.reduce<Digest | undefined>((best, d) => (!best || d.end > best.end || (d.end === best.end && d.start === part.start) ? d : best), undefined);
  const task = useAiTask<DigestData>(), [wrote, setWrote] = useState(false);
  const digest: (DigestData & { by: string }) | null = task.state === "done" ? { ...task.data, by: task.by } : kept ?? null;
  const older = !wrote && !!kept && part.end - kept.end > OLDER;
  const enough = part.text.length >= FEWEST_LETTERS;
  /** When only "the part around it" may be sent, a long part is cut to its last pages. */
  const from = ai.share === "part" ? pieceAround(part.text, part.text.length, PART_MAX).start : 0;
  const lastOnly = task.state === "done" ? from > 0 : !!kept && kept.start > part.start;

  // Kept under what was really sent, and named so on the item's page.
  const sent = () => digestKey(from ? part.back([from, from + 1])[0] : part.start, part.end, textKey(part.text.slice(from)), from ? `${part.title || "What you’ve read"}, the last pages` : part.title, part.start);
  const write = (fresh: boolean) => void task.run((signal) => askOnce("digest", { docId: doc.id, kind: DIGEST, key: sent() }, {
    prompt: `Give me the main points${part.title ? ` of “${part.title}”` : ""}.`,
    context: ai.context({ text: part.text, at: part.text.length, upTo: part.text.length }), signal,
  }, fresh)).then((out) => { if (out) setWrote(true); });

  const marked = api!.highlights.filter((h) => h._pos && h._pos[0] >= part.start && h._pos[0] < part.end && meaningOf(h.color, settings.meanings) === "important");
  /** Only the points whose words are really there. */
  const points = digest?.points.flatMap((p) => { const at = findQuote(part.text, p.quote); return at ? [{ text: p.text, at: part.back(at) }] : []; }) ?? [];
  const own = useMemo((): Place[] => {
    const n = part.text.length < 4000 ? 3 : part.text.length < 12_000 ? 4 : 5, lang = unitsOf(api!).lang;
    const key = keySentences(part.text, n, lang);
    // A poem or a list has no full sentences to choose from: then its last lines.
    return (key.length ? key : [...part.text.matchAll(/[^\n]+/g)].slice(-n).map((m): Place => [m.index, m.index + m[0].length])).map(part.back);
  }, [api, part]);
  const whole = api!.text();
  /** Not what is listed above already, as their own. */
  const rest = own.filter(([a, b]) => !marked.some((h) => h._pos![0] < b && h._pos![1] > a));
  const link = (key: number, at: Place, words: ReactNode) => (
    <li key={key}><button type="button" className="rescue-place" title="Go to this place" onClick={() => onGo(at)}><span lang={doc.lang}>{words}</span><Icon name="back" /></button></li>
  );

  return (
    <Sheet
      id={id} title="Main points" lead={part.name} className={`rescue dg ${task.state === "idle" ? "" : "is-steady"}`} onClose={onLeave}
      footer={<button type="button" className="rx-btn is-main" onClick={() => { onLeave(); setSheet(null); }}>Go on reading</button>}
    >
      {choice}
      {marked.length > 0 && (
        <Group title="You marked as important">
          <ul className="rescue-places">{marked.map((h, i) => link(i, h._pos!, <>{passageWords(h)}{h.note && <em>{h.note}</em>}</>))}</ul>
        </Group>
      )}
      {!enough && !digest ? <p className="rescue-say">You’ve only just begun this part. Read a little further, then look again.</p> : (
        <>
          <div className="rescue-answer" aria-busy={task.state === "asking"}>
            {task.state === "asking" && <AiWait onStop={task.stop}>Writing the main points…</AiWait>}
            {task.state === "failed" && <AiProblem error={task.error} onRetry={() => write(true)} />}
            {digest && task.state !== "asking" && (
              <>
                <p className="dg-summary" lang={doc.lang}>{digest.summary}</p>
                <ul className="rescue-places">{points.map((p, i) => link(i, p.at, p.text))}</ul>
                {digest.terms.length > 0 && <dl className="dg-terms" lang={doc.lang}>{digest.terms.map((t) => <div key={t.term}><dt>{t.term}</dt><dd>{t.meaning}</dd></div>)}</dl>}
                <AiBy by={digest.by}>{[lastOnly && "It tells only the last pages you read of this part.", older && "Written when you had read less of it."].filter(Boolean).join(" ")}</AiBy>
                {(older || (lastOnly && !from)) && ai.ready && ai.mayReadAlong && <button type="button" className="rescue-link" onClick={() => write(true)}><Icon name="sparkles" />Write it again</button>}
              </>
            )}
          </div>
          {!digest && (
            <>
              <ul className="rescue-places dg-own">{rest.map((p, i) => link(i, p, whole.slice(...p)))}</ul>
              {task.state !== "asking" && (ai.ready ? (ai.mayReadAlong
                ? <button type="button" className="rx-btn" onClick={() => write(false)}><Icon name="sparkles" />Write a summary</button>
                : <p className="rx-note">These are sentences from the text itself: your settings send only words you pick. <a href={hrefFor.settings("privacy")}>Change that</a></p>)
                : <WithoutAi ai={ai} adds="Paperdesk can also write a short summary" />)}
            </>
          )}
          <Next part={part} digest={digest} points={points.map((p) => p.text)} own={own} onAway={onAway} />
        </>
      )}
      <p className="rescue-heard" role="status">{task.state === "done" ? "The main points are ready." : ""}</p>
    </Sheet>
  );
}

/** What can be done with them, small, at the end. */
function Next({ part, digest, points, own, onAway }: { part: ThisPart; digest: (DigestData & Pick<Digest, "by">) | null; points: string[]; own: Place[]; onAway(): void }) {
  const r = useReader(), { api, doc, panel, toast } = r, [added, setAdded] = useState(false), [noted, setNoted] = useState(false);
  const terms = digest?.terms ?? [];
  // Terms that have a card already aren't offered again.
  const [fresh, setFresh] = useState(terms);
  const names = terms.map((t) => t.term).join("\n");
  useEffect(() => {
    let live = true;
    void listCards(doc.id).catch(() => []).then((cards) => { const have = new Set(cards.map((c) => fold(c.front))); if (live) setFresh(terms.filter((t) => !have.has(fold(t.term)))); });
    return () => { live = false; };
  }, [doc.id, names, added]); // eslint-disable-line react-hooks/exhaustive-deps

  const addTerms = async () => {
    try {
      const made = await addCards(fresh.map((t) => ({ kind: "word", docId: doc.id, front: t.term, back: t.meaning, source: "ai" })));
      setAdded(true);
      toast(`Added ${made.length} flashcard${made.length === 1 ? "" : "s"}`, false, { label: "Undo", run: () => { void Promise.all(made.map((c) => removeCard(c.id))).then(() => setAdded(false)); } });
    } catch { toast("Couldn’t add them. Try again.", true); }
  };
  const toNotepad = () => {
    const title = `Main points: ${part.title || doc.title}`;
    const md = digest ? pointsMarkdown(title, { summary: digest.summary, points, terms, by: digest.by }) : pointsMarkdown(title, { points: own.map((p) => written(api!, ...p).words) });
    panel.clip(md).then(() => { setNoted(true); toast("Added to your notepad"); }, () => toast("Couldn’t add it to the notepad", true));
  };
  const go = (id: "check" | "actions", arg: { offset: number; end?: number }) => { onAway(); if (!r.run(id, arg)) toast("That didn’t open. Try again in a moment."); };

  return (
    <div className="dg-next">
      {terms.length > 0 && (fresh.length > 0
        ? <button type="button" className="rescue-link" onClick={() => void addTerms()}><Icon name="cards" />Add {fresh.length === 1 ? "this term" : `these ${fresh.length} terms`} to my flashcards</button>
        : <p className="rx-note">The terms are in your flashcards.</p>)}
      <button type="button" className="rescue-link" disabled={noted} onClick={toNotepad}><Icon name="notepad" />{noted ? "It’s in your notepad" : "Put this in my notepad"}</button>
      {r.can("check") && <button type="button" className="rescue-link" onClick={() => go("check", { offset: Math.max(part.start, part.end - 2) })}><Icon name="cards" />Ask me about it</button>}
      {r.can("actions") && <button type="button" className="rescue-link" onClick={() => go("actions", { offset: part.start, end: part.end })}><Icon name="task" />What can I do with this?</button>}
    </div>
  );
}
