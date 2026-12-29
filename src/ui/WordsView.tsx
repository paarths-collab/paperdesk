// The My Words view in Notes: every word looked up while reading, newest first, with what it means, the
// sentence it was read in, any note of your own and the book. Choosing one opens the book at that place.
import { useMemo } from "react";
import type { Doc, Highlight } from "../lib/types";
import { quoteHref } from "../lib/notesMarkdown";
import { allWords, listDocs, removeHighlight, useLive } from "./notesDeps";
import { toast } from "./toast";
import { Icon } from "./icons";

const short = (s: string) => (s.length > 40 ? `${s.slice(0, 40).trim()}…` : s);

export function WordsView() {
  const words = useLive(() => allWords(), [], undefined as Highlight[] | undefined);
  // Undefined until the books have loaded, so a word never says its book is gone too soon.
  const docs = useLive(() => listDocs(), [], undefined as Doc[] | undefined);
  const titles = useMemo(() => new Map((docs || []).map((d) => [d.id, d.title || "Untitled"])), [docs]);

  async function remove(h: Highlight) {
    try {
      await removeHighlight(h.id);
      toast(`Removed “${short(h.text)}”. You can restore it from Recovery.`);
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
      <ul className="hl-rows">
        {words.map((h) => {
          const title = titles.get(h.docId);
          const sentence = h.lookup?.sentence.trim() || "";
          const entry = (
            <>
              <b className="word-text">{h.text}</b>
              <p className="word-meaning">{h.lookup?.meaning}</p>
              {h.note.trim() ? <p className="hl-note">{h.note}</p> : null}
              {sentence && sentence !== h.text.trim() ? <blockquote>{sentence}</blockquote> : null}
              <p className="hl-src">
                <span>{title ?? "Book removed"}</span>
                {title !== undefined ? <i className="word-go" aria-hidden="true">↗</i> : null}
              </p>
            </>
          );
          return (
            <li key={h.id} className="hl-row word-row">
              {title === undefined
                ? <div className="hl-body">{entry}</div>
                : <a className="hl-body" href={quoteHref(h.docId, h.id)}>{entry}</a>}
              <button type="button" className="btn ghost word-remove" aria-label={`Remove ${short(h.text)}`} title="Remove" onClick={() => void remove(h)}><Icon name="trash" /></button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
