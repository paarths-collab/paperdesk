// The My Words view in Notes: every word looked up while reading and every word card ("Add to my words"),
// newest first, with what it means, the sentence it was read in, any note of your own and the book. Choosing one
// opens the book at that place.
import { useMemo } from "react";
import type { Card, Doc, Highlight } from "../lib/types";
import { passageWords } from "../lib/highlightWords";
import { quoteHref } from "../lib/notesMarkdown";
import { allCards, allWords, listDocs, removeCard, removeHighlight, useLive } from "./notesDeps";
import { toast } from "./toast";
import { Icon } from "./icons";

const short = (s: string) => (s.length > 40 ? `${s.slice(0, 40).trim()}…` : s);

/** A line of the list: a word saved by Meaning, or a word card. */
interface Word { id: string; docId: string; at: string; created: number; word: string; meaning: string; sentence: string; note: string; ai: boolean; remove(): Promise<unknown> }
const saved = (h: Highlight): Word => ({ id: h.id, docId: h.docId, at: h.id, created: h.created, word: passageWords(h), meaning: h.lookup?.meaning ?? "", sentence: h.lookup?.sentence.trim() ?? "", note: h.note.trim(), ai: false, remove: () => removeHighlight(h.id) });
// (What Meaning answered is named once above the list; a card says for itself when the AI wrote it.)
const carded = (c: Card): Word => ({ id: c.id, docId: c.docId, at: c.highlightId, created: c.created, word: c.front, meaning: c.back.trim(), sentence: c.context.trim(), note: "", ai: c.source === "ai" && !!c.back.trim(), remove: () => removeCard(c.id) });

export function WordsView() {
  const lookups = useLive(() => allWords(), [], undefined as Highlight[] | undefined);
  const cards = useLive(() => allCards(), [], undefined as Card[] | undefined);
  // Undefined until the books have loaded, so a word never says its book is gone too soon.
  const docs = useLive(() => listDocs(), [], undefined as Doc[] | undefined);
  const titles = useMemo(() => new Map((docs || []).map((d) => [d.id, d.title || "Untitled"])), [docs]);
  const words = useMemo(() => lookups && cards && [...lookups.map(saved), ...cards.filter((c) => c.kind === "word").map(carded)].sort((a, b) => b.created - a.created), [lookups, cards]);

  async function remove(w: Word) {
    try {
      await w.remove();
      toast(`Removed “${short(w.word)}”. You can restore it from Recovery.`);
    } catch {
      toast("That word couldn’t be removed. Try again.", true);
    }
  }

  if (!words || !docs) return <div className="hl-view" aria-busy="true" />;
  if (!words.length) {
    return (
      <div className="hl-view">
        <div className="empty">
          <b>No words yet.</b>
          Select a word while you read and tap Meaning.
        </div>
      </div>
    );
  }
  return (
    <div className="hl-view">
      {lookups!.length > 0 && <p className="word-by">Explanations from Meaning are written by AI. They can be wrong.</p>}
      <ul className="hl-rows">
        {words.map((w) => {
          const title = titles.get(w.docId);
          const entry = (
            <>
              <b className="word-text">{w.word}</b>
              {w.meaning ? <p className="word-meaning">{w.meaning}</p> : null}
              {w.ai ? <p className="word-by">Written by AI. It can be wrong.</p> : null}
              {w.note ? <p className="hl-note">{w.note}</p> : null}
              {w.sentence && w.sentence !== w.word.trim() ? <blockquote>{w.sentence}</blockquote> : null}
              {w.docId ? (
                <p className="hl-src">
                  <span>{title ?? "Book removed"}</span>
                  {title !== undefined ? <i className="word-go" aria-hidden="true">↗</i> : null}
                </p>
              ) : null}
            </>
          );
          return (
            <li key={w.id} className="hl-row word-row">
              {title === undefined
                ? <div className="hl-body">{entry}</div>
                : <a className="hl-body" href={quoteHref(w.docId, w.at)}>{entry}</a>}
              <button type="button" className="btn ghost word-remove" aria-label={`Remove ${short(w.word)}`} title="Remove" onClick={() => void remove(w)}><Icon name="trash" /></button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
