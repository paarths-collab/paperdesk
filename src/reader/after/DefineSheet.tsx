// Look up: a word in its sentence, what the dictionary says it means, and how it sounds. What it means right here is
// asked of the AI only when that button is pressed. Answers are kept, so the same word costs nothing the next time.
// Without either there is room for a meaning of one's own.
import { useEffect, useId, useState } from "react";
import { addCard, updateCard } from "../../lib/study";
import type { Card } from "../../lib/types";
import { AiBy, AiProblem, AiWait, useAiTask } from "../../ui/AiTask";
import { guessPos } from "../../lib/lookup";
import { useAiHelp } from "../aiHelp";
import { lookingAt } from "../passage";
import { useReader } from "../reader";
import { useTyped } from "../typed";
import { Icon } from "../shared";
import { Sheet, Toggle } from "../sheet";
import { mayLose, useAsksToLeave } from "../../ui/leave";
import { parseHash } from "../../ui/router";
import { findWord, lookedUp, lookUp, meaningText, ownLanguage, type Definition } from "./define";
import { wordCard } from "./made";
import { sentenceOf, wordCardFor, wordCount, wordOf, type Passage } from "./make";
import { canSpeak, speak } from "./speak";
import { Dictionary, useDictionary } from "./Dictionary";
import { setUnderlines, underlinesOn } from "./met";
import type { Subject } from "./subject";

export function DefineSheet({ about, onEdit }: { about: Subject; onEdit(card: Card): void }) {
  const [p, setP] = useState(about.p);
  return p.text ? <Meaning about={about} p={p} onEdit={onEdit} /> : <WhichWord onWord={setP} />;
}

/** Look up was pressed without a word selected. */
function WhichWord({ onWord }: { onWord(p: Passage): void }) {
  const r = useReader(), [typed, setTyped, forget] = useTyped(`${r.doc.id}:word`, ""), field = useId(), word = typed.trim();
  return (
    <Sheet id="define" title="Look up a word">
      <form className="af-fields" onSubmit={(e) => { e.preventDefault(); if (word && r.api) { forget(); onWord(findWord(r.api, word, lookingAt(r))); } }}>
        <label htmlFor={field}>Which word?</label>
        <input id={field} className="rx-field" value={typed} data-first autoComplete="off" autoCapitalize="none" onChange={(e) => setTyped(e.target.value)} />
        <button type="submit" className="rx-btn is-main af-extra" disabled={!word}>Look up</button>
      </form>
    </Sheet>
  );
}

function Meaning({ about, p, onEdit }: { about: Subject; p: Passage; onEdit(card: Card): void }) {
  const { api, doc, setSheet, toast } = useReader(), ai = useAiHelp(), field = useId(), task = useAiTask<Definition>(), word = wordOf(p);
  const [card, setCard] = useState<Card | undefined>(about.card), [own, setOwn, forget] = useTyped(`${doc.id}:meaning:${word}`, "");
  const [checked, setChecked] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const dictionary = useDictionary(p, word), [underline, setUnderline] = useState(underlinesOn);

  const ask = () => { void task.run((signal) => lookUp(doc.id, p, ai.context({ text: sentenceOf(p), passage: { text: word, section: p.section } }), signal)); };
  // What is known already comes first.
  useEffect(() => {
    let live = true;
    void (async () => {
      const [there, kept] = await Promise.all([about.card ?? wordCard(word).catch(() => undefined), lookedUp(doc.id, p).catch(() => undefined)]);
      if (!live) return;
      setCard(there);
      setChecked(true);
      if (kept) task.set(kept.data, kept.by);
    })();
    return () => { live = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const found = task.state === "done" ? task.data : null;
  // One's own words first, then what the AI said of this sentence, then the dictionary.
  const meaning = own.trim() || (found ? meaningText(found) : dictionary.meaning);
  // A meaning in one's own words isn't dropped without asking.
  const typed = () => own.trim() !== "";
  useAsksToLeave(typed, (hash) => { const to = parseHash(hash); return to.name === "read" && to.id === doc.id; }, forget);
  // A word that was waiting for its meaning gets it as soon as it is known.
  const source = own.trim() ? "me" as const : found ? "ai" as const : "auto" as const;
  const waiting = meaning && !own.trim() && card && !card.back ? card.id : null;
  useEffect(() => { if (waiting) updateCard(waiting, { back: meaning, source }).then(setCard, () => {}); }, [waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true); setError("");
    const row = { back: meaning, source: meaning ? source : "me" as const };
    try {
      if (card) await updateCard(card.id, row); else await addCard({ ...wordCardFor(p), ...row, docId: doc.id, highlightId: about.h?.id ?? "" });
      forget();
      setSheet(null);
      toast(card ? "Meaning saved" : "Added to your words");
    } catch (e) { setError(`That couldn’t be saved. ${(e as Error).message}`); setBusy(false); }
  };
  const listen = () => { if (api?.narrator.state().playing) api.narrator.pause(); speak(word, p.lang); };

  const asking = task.state === "asking", idle = checked && !found && !asking;
  return (
    <Sheet
      id="define" title="Look up" mayClose={() => { const yes = mayLose(typed()); if (yes) forget(); return yes; }}
      footer={card?.back
        ? <>
          <span className="af-in"><Icon name="check" />In your words</span>
          <button type="button" className="rx-btn is-quiet" onClick={() => onEdit(card)}>Edit</button>
          {(found || own.trim()) && meaning !== card.back && <button type="button" className="rx-btn is-main" disabled={busy} onClick={save}>Use this meaning</button>}
        </>
        : <button type="button" className="rx-btn is-main" disabled={busy || asking || !checked || (!!card && !meaning)} onClick={save}>{card ? "Save its meaning" : "Add to my words"}</button>}
    >
      <div className="af-word">
        <p lang={/[\u0900-\u097f]/.test(word) ? "hi" : undefined}><b>{word}</b>{found?.kind && <span>{found.kind}</span>}</p>
        {canSpeak() && <button type="button" className="rx-btn is-quiet" onClick={listen}><Icon name="volume" />Read it aloud</button>}
      </div>
      {wordCount(sentenceOf(p), p.lang) > wordCount(p.text, p.lang) && <p className="af-sentence">{p.head}<mark>{p.text}</mark>{p.tail}</p>}
      <Dictionary state={dictionary} pos={guessPos(word, p.head, p.tail)} />
      {asking && <AiWait onStop={task.stop}>Looking up what it means here…</AiWait>}
      {task.state === "failed" && <AiProblem error={task.error} onRetry={ask} />}
      <div aria-live="polite">
        {found && (
          <dl className="af-meaning">
            {found.here && <><dt>What it means here</dt><dd className="is-main">{found.here}</dd></>}
            {found.meaning && <><dt>In general</dt><dd>{found.meaning}</dd></>}
            {found.translation && <><dt>In {ownLanguage()}</dt><dd>{found.translation}</dd></>}
            {found.example && <><dt>Example</dt><dd>{found.example}</dd></>}
          </dl>
        )}
        {idle && card?.back && <dl className="af-meaning"><dt>On your flashcard</dt><dd className="is-main">{card.back}</dd></dl>}
      </div>
      {task.state === "done" && <AiBy by={task.by} />}
      {idle && ai.ready && task.state === "idle" && <button type="button" className="rx-btn is-quiet af-extra" onClick={ask}><Icon name="sparkles" />What it means here</button>}
      {idle && !card?.back && (
        <div className="af-fields">
          <label htmlFor={field}>{dictionary.meaning ? "In your own words (if you like)" : "What do you think it means?"}</label>
          <textarea id={field} className="rx-field" rows={2} value={own} onChange={(e) => setOwn(e.target.value)} />
          <p className="rx-note">{ai.ready ? "" : `${ai.why} `}Your own words are the easiest to remember.</p>
        </div>
      )}
      <Toggle name="Underline words I’ve met" about="A dotted line under your words wherever they turn up." on={underline} onChange={(v) => { setUnderline(v); setUnderlines(v); }} />
      {error && <p className="rx-error" role="alert">{error}</p>}
    </Sheet>
  );
}
