// The words of one moment, with the letter to look at always in the same spot between two small marks, so the eyes
// don't have to move. Long words get smaller letters until both ends fit.
import { useLayoutEffect, useRef } from "react";
import { lookAt } from "./letters";

/** Where that spot is across the box: words stick out further after it than before it. */
const SPOT = 0.38;

export function Word({ text, lang, rtl }: { text: string; lang: string; rtl: boolean }) {
  const [a, b] = lookAt(text, lang), word = useRef<HTMLDivElement>(null), eye = useRef<HTMLSpanElement>(null), spot = rtl ? 1 - SPOT : SPOT;
  useLayoutEffect(() => {
    const el = word.current!, place = (size: number) => {
      el.style.fontSize = `${size}em`;
      el.style.transform = "none";
      const box = el.parentElement!.getBoundingClientRect(), all = el.getBoundingClientRect(), letter = eye.current!.getBoundingClientRect(), middle = letter.left + letter.width / 2;
      const x = box.width * spot;
      el.style.transform = `translateX(${x - (middle - box.left)}px)`;
      return Math.min(x / (middle - all.left), (box.width - x) / (all.right - middle));
    };
    const fit = () => { const room = place(1); if (room < 1) place(room * 0.98); };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [text, spot]);
  return (
    <div className="fw-spot" aria-hidden="true" style={{ "--spot": `${spot * 100}%` } as React.CSSProperties}>
      <div className="fw-word" ref={word} dir={rtl ? "rtl" : "ltr"} lang={lang}>{text.slice(0, a)}<span ref={eye}>{text.slice(a, b)}</span>{text.slice(b)}</div>
    </div>
  );
}
