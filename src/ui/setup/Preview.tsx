// A few sentences that read themselves, to show what an aid does: the mark moves on by itself, the rest is dimmed,
// the ruler follows. The text is a sample of the page as it will look, not the reader itself.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { phrases, sentences } from "../../lib/sentences";
import type { Settings } from "../../lib/types";
import { Icon } from "../icons";
import { sampleStyle } from "./sample";

const TEXT = [
  "You don’t have to read fast to read well. When your mind wanders, find the line again and go on from there.",
  "A few quiet minutes a day add up to whole books. Read what you like, in the way that suits you.",
];
/** Long enough to read a phrase without hurry. */
const STEP_MS = 1700;

/** The text cut up: paragraphs of sentences of phrases, the phrases numbered from the start. */
function cut(size: number) {
  let n = 0;
  return TEXT.map((text) => sentences(text).map(([a, b]) => phrases(text.slice(a, b), size).map(([c, d]) => ({ n: n++, words: text.slice(a + c, a + d) }))));
}
const stillness = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Preview({ settings: s }: { settings: Settings }) {
  const { guide, spotlight, ruler, phrase } = s.modes;
  const parts = useMemo(() => cut(phrase), [phrase]);
  const count = parts.flat(2).length, moves = guide !== "off" || spotlight || ruler;
  const [at, setAt] = useState(0), [playing, setPlaying] = useState(() => !stillness());
  useEffect(() => {
    if (!playing || !moves) return;
    const timer = setInterval(() => setAt((n) => (n + 1) % count), STEP_MS);
    return () => clearInterval(timer);
  }, [playing, moves, count]);

  // The ruler lies on the line the marked words are on, and shows the next one too.
  const here = useRef<HTMLSpanElement>(null), band = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const line = here.current?.getClientRects()[0], page = band.current?.offsetParent?.getBoundingClientRect();
    if (line && page) band.current!.style.setProperty("--middle", `${line.top + line.height / 2 - page.top}px`);
  });

  // What is marked, and what stays clear when the rest is dimmed: the same piece of text.
  const unit = guide === "off" ? "paragraph" : guide;
  const mark = (is: string, piece: { n: number }[]) => (unit === is && piece.some((x) => x.n === at) ? "is-here" : undefined);
  return (
    <div className="setup-preview">
      <div className={`setup-sample${guide === "off" ? "" : " is-marking"}${spotlight ? " is-dim" : ""}`} style={sampleStyle(s)}>
        {parts.map((paragraph, p) => (
          <p key={p} className={mark("paragraph", paragraph.flat())}>
            {paragraph.map((sentence, i) => (
              <Fragment key={i}>{i > 0 && " "}<span className={mark("sentence", sentence)}>
                {sentence.map((x, j) => <Fragment key={x.n}>{j > 0 && " "}<span ref={x.n === at ? here : undefined} className={mark("phrase", [x])}>{x.words}</span></Fragment>)}
              </span></Fragment>
            ))}
          </p>
        ))}
        {ruler && <div className="setup-ruler" ref={band} />}
      </div>
      {s.recall.questions && <p className="setup-question"><Icon name="cards" />What was that about, in a few words?</p>}
      {moves && <button type="button" className="btn ghost" onClick={() => setPlaying(!playing)}><Icon name={playing ? "pause" : "play"} />{playing ? "Pause" : "Play"}</button>}
    </div>
  );
}
