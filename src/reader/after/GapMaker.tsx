// "Hide a word": the sentence as words to tap. A hidden word stays readable here, so it can be shown again; the card
// asks for it with a blank.
import { useRef, useState } from "react";
import { gapWords, toggleWord } from "./gap";

export function GapMaker({ front, lang, onChange }: { front: string; lang?: string; onChange(front: string): void }) {
  const { text, at, hidden } = gapWords(front, lang), box = useRef<HTMLParagraphElement>(null);
  // One stop for the Tab key; the arrows go from word to word.
  const [here, setHere] = useState(() => Math.max(0, hidden.indexOf(true)));
  const go = (e: React.KeyboardEvent) => {
    const to = { ArrowRight: here + 1, ArrowDown: here + 1, ArrowLeft: here - 1, ArrowUp: here - 1, Home: 0, End: at.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(at.length - 1, to));
    setHere(next);
    box.current?.querySelectorAll<HTMLElement>("button")[next]?.focus();
  };
  return (
    <p className="af-gap" role="group" aria-label="Words to hide" ref={box} onKeyDown={go}>
      {at.map(([a, b], i) => (
        <button key={i} type="button" aria-pressed={hidden[i]} tabIndex={i === here ? 0 : -1} data-joined={(hidden[i] && hidden[i + 1]) || undefined}
          onClick={() => { setHere(i); onChange(toggleWord(front, i, lang)); }}>{text.slice(a, b)}</button>
      ))}
    </p>
  );
}
