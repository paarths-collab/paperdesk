// What Wiktionary says a word means, and Wikipedia about a name. No AI: the word alone is asked for, through
// Paperdesk's server, and what is found is kept with the item. Every answer says where it is from.
import { useEffect, useState } from "react";
import { bestSenses, guessPos, keptLookup, LICENCE, looksLikeName, lookUpWord, NoLookup, sourceName, type Found, type What } from "../../lib/lookup";
import { AiWait } from "../../ui/AiTask";
import { useReader } from "../reader";
import type { Passage } from "./make";

const TOLD = "paperdesk:lookup-told";
const told = () => { try { return !!localStorage.getItem(TOLD); } catch { return true; } };

export interface DictionaryState {
  asking: boolean;
  word?: Found;
  topic?: Found;
  /** Why there is nothing, in a sentence ("" when there is something). */
  why: string;
  /** The first time: where the word goes. */
  first: boolean;
  /** What goes on a card: the first meaning. */
  meaning: string;
}

export function useDictionary(p: Passage, word: string): DictionaryState {
  const { doc, settings } = useReader(), on = settings.lookUp !== false;
  const [state, set] = useState<{ asking: boolean; word?: Found; topic?: Found; why: string }>({ asking: true, why: "" });
  const [first] = useState(() => on && !told());
  const lang = /[\u0900-\u097f]/.test(word) ? "hi" : (p.lang || "en").split("-")[0];

  useEffect(() => {
    const stop = new AbortController();
    const name = looksLikeName(word, p.head);
    // A capital that only begins a sentence is not asked for: "Reading" is not the town. German writes its nouns so.
    const small = !name && lang !== "de" && /^\p{Lu}[^\p{Lu}]*$/u.test(word) ? word.toLocaleLowerCase(lang) : word;
    const ask = async (what: What) => { const w = what === "word" ? small : word; return (on ? lookUpWord(doc.id, w, lang, what, stop.signal) : keptLookup(doc.id, w, lang, what)).then((x) => x ?? undefined); };
    void (async () => {
      let why = "", meant: Found | undefined, about: Found | undefined;
      try {
        meant = await ask("word");
        if (name || !meant) about = await ask("topic");
        if (!meant && !about) why = on ? "Neither Wiktionary nor Wikipedia has an entry for this." : "Looking words up is switched off in Settings.";
      } catch (e) { why = e instanceof NoLookup ? e.message : "The dictionary couldn’t be reached."; }
      if (stop.signal.aborted) return;
      if (on) try { localStorage.setItem(TOLD, "1"); } catch { /* it is said again next time */ }
      set({ asking: false, word: meant, topic: about, why });
    })();
    return () => stop.abort();
  }, [doc.id, word, lang, on]); // eslint-disable-line react-hooks/exhaustive-deps

  const sense = state.word?.source === "wiktionary" ? bestSenses(state.word.senses, guessPos(word, p.head, p.tail), 1)[0]?.meaning : undefined;
  const summary = state.topic?.source === "wikipedia" ? state.topic.text.split(/(?<=[.!?।])\s/)[0] : undefined;
  return { ...state, first, meaning: (looksLikeName(word, p.head) ? summary ?? sense : sense ?? summary) ?? "" };
}

const From = ({ found }: { found: Found }) => (
  <p className="af-from">From <a href={found.url} target="_blank" rel="noreferrer noopener">{sourceName(found)}</a> (<a href={LICENCE.url} target="_blank" rel="noreferrer noopener">{LICENCE.name}</a>)</p>
);

export function Dictionary({ state, pos }: { state: DictionaryState; pos: string }) {
  const { word, topic } = state;
  return (
    <div aria-live="polite">
      {state.first && <p className="rx-note">The word, and nothing else, is looked up in Wiktionary and Wikipedia. You can switch this off in Settings, under AI and privacy.</p>}
      {state.asking && <AiWait>Looking it up in the dictionary…</AiWait>}
      {word?.source === "wiktionary" && (
        <>
          {word.form && <h3 className="af-h">{word.word}</h3>}
          {word.form && <p className="rx-note">{word.form}.</p>}
          <ol className="af-dict">{bestSenses(word.senses, pos).map((s, i) => <li key={i}><small>{s.pos}</small>{s.meaning}{s.example && <small>“{s.example}”</small>}</li>)}</ol>
          <From found={word} />
        </>
      )}
      {topic?.source === "wikipedia" && <><h3 className="af-h">{topic.word}</h3><p className="af-topic">{topic.text}</p><From found={topic} /></>}
      {state.why && <p className="rx-note af-why">{state.why}</p>}
    </div>
  );
}
