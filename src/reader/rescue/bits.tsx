// Small pieces the help sheets share.
import { useLayoutEffect, useRef, useState } from "react";
import { OFFLINE_MESSAGE } from "../../lib/ai";
import { CHECKING } from "../../lib/aiContext";
import { hrefFor } from "../../ui/router";
import type { AiHelp } from "../aiHelp";

/** The passage they asked about, a few lines of it until they ask for more. `lang` is the item's language, so a screen reader says it in the right voice. */
export function Quote({ text, lang }: { text: string; lang?: string }) {
  const box = useRef<HTMLQuoteElement>(null), [all, setAll] = useState(false), [cut, setCut] = useState(false);
  useLayoutEffect(() => { setAll(false); }, [text]);
  useLayoutEffect(() => { const el = box.current; if (el && !all) setCut(el.scrollHeight > el.clientHeight + 2); }, [text, all]);
  return (
    <div className="rescue-quote">
      <blockquote ref={box} lang={lang} className={all ? "" : "is-short"}>{text}</blockquote>
      {cut && <button type="button" className="rescue-link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show less" : "Show all of it"}</button>}
    </div>
  );
}

/** One quiet line: what AI would add here, why it can't now, and where to change that. */
export function WithoutAi({ ai, adds }: { ai: AiHelp; adds: string }) {
  // Their own choice: nothing to praise AI for here.
  if (ai.away) return <p className="rx-note">{ai.why} <a href={ai.away}>Change this</a></p>;
  return <p className="rx-note">With AI, {adds}. {ai.why}{ai.why !== OFFLINE_MESSAGE && ai.why !== CHECKING && <> <a href={hrefFor.settings("ai")}>Open Settings</a></>}</p>;
}
