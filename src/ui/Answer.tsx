import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { closest, MARKS, passagesUsed, placeMarks, pointsTo, statementAt, type Source } from "../lib/cited";
import type { Place } from "../lib/search";
import "./answer.css";

/** A passage an answer can rest on, and the way to it: `go` gets the place in the passage that fits best, `href` is for elsewhere. */
export interface AnswerSource extends Source { href?: string | ((place: Place) => string); go?(place: Place): void }

interface Props {
  text: string;
  /** The passages that went along with the question, in the order of their numbers. The marks in the answer then open them. */
  sources?: AnswerSource[];
  /** False while the answer is still being written. */
  done?: boolean;
}

/** The answer as paragraphs and lists, with **bold** and the marks that say where something is from. Plain text only: nothing from the answer becomes HTML. */
export function Answer({ text, sources, done = true }: Props) {
  const id = useId(), [open, setOpen] = useState<{ line: string; at: string; p: number; said: string } | null>(null);
  const marked = sources ? placeMarks(text, sources.length, done) : text, order = sources ? passagesUsed(text, sources.length) : [];
  const blocks = marked.replace(/\r/g, "").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);

  /** Bold words and marks. `key` says which line this is: a passage opens under its own line. */
  function inline(s: string, key: string, whole = s, from = 0): ReactNode[] {
    let at = 0;
    return s.split(/(\*\*[^*]+\*\*|[\ue100-\ue28f]+)/g).map((part, i) => {
      const start = from + at;
      at += part.length;
      if (/^\*\*[^*]+\*\*$/.test(part)) return <b key={i}>{inline(part.slice(2, -2), key, whole, start + 2)}</b>;
      if (!sources || !part || part.search(MARKS) !== 0) return part;
      return <span className="cites" key={i}>{pointsTo(part).map((p) => {
        const here = `${key}:${start}:${p}`, on = open?.at === here;
        return <button key={p} type="button" className="cite" aria-expanded={on} aria-controls={on ? id : undefined} aria-label={`Where this comes from: ${order.indexOf(p) + 1}`}
          onClick={() => setOpen(on ? null : { line: key, at: here, p, said: statementAt(whole, start) })}>{order.indexOf(p) + 1}</button>;
      })}</span>;
    });
  }
  const from = (key: string) => open?.line === key && sources?.[open.p] && <From key={open.at} id={id} source={sources[open.p]} said={open.said} onClose={() => setOpen(null)} />;

  return (
    <div className="rp-answer">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
          const ordered = /^\s*\d/.test(lines[0]);
          const items = lines.map((l, k) => <li key={k}>{inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ""), `${i}.${k}`)}{from(`${i}.${k}`)}</li>);
          return ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>;
        }
        if (/^#{1,4}\s/.test(b)) return <div key={i}><p className="rp-h">{inline(b.replace(/^#{1,4}\s+/, ""), `${i}`)}</p>{from(`${i}`)}</div>;
        const p = <p key={i}>{lines.map((l, k) => <span key={k}>{k > 0 && <br />}{inline(l, `${i}.${k}`)}</span>)}</p>, under = lines.map((_, k) => from(`${i}.${k}`)).find(Boolean);
        return under ? <div key={i}>{p}{under}</div> : p;
      })}
    </div>
  );
}

/** The words of the passage, with the sentence that fits marked, and the way there. Long ones begin near that sentence. */
function From({ id, source, said, onClose }: { id: string; source: AnswerSource; said: string; onClose(): void }) {
  const [whole, setWhole] = useState(false), { text, title } = source, box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.scrollIntoView?.({ block: "nearest" }); }, []);
  const fits = closest(text, said), [a, b] = fits ?? [0, 0], place: Place = fits ?? [0, text.length];
  const cutOff = !whole && text.length > 420, start = cutOff && a > 160 ? text.indexOf(" ", a - 120) + 1 : 0, end = cutOff ? Math.max(b, text.indexOf(" ", Math.min(text.length - 1, Math.max(b, start + 360)))) : text.length;
  const href = typeof source.href === "function" ? source.href(place) : source.href;
  return (
    <div className="cite-from" id={id} ref={box} role="group" aria-label={title ? `From ${title}` : "Where this comes from"} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      {title && <p className="cite-title">{title}</p>}
      <blockquote dir="auto">{start > 0 && "… "}{text.slice(start, a)}{fits && <mark>{text.slice(a, b)}</mark>}{text.slice(b, end)}{end < text.length && " …"}</blockquote>
      <p className="cite-do">
        {href ? <a className="cite-go" href={href}>Go there</a> : source.go && <button type="button" className="cite-go" onClick={() => source.go!(place)}>Go there</button>}
        {cutOff && (start > 0 || end < text.length) && <button type="button" className="cite-go" onClick={() => setWhole(true)}>Show all of it</button>}
      </p>
    </div>
  );
}
