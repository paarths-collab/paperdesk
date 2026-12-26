import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { closest, MARKS, passagesUsed, placeMarks, pointsTo, statementAt, type Source } from "../lib/cited";
import { markdownToDoc, type PMNode } from "../lib/notesMarkdown";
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

/**
 * An answer from the AI. It is written in Markdown, read by the notes' own reader and drawn as elements: nothing from
 * the answer becomes HTML. With `sources`, the marks that say where something is from open those passages.
 */
export function Answer({ text, sources, done = true }: Props) {
  const id = useId(), [open, setOpen] = useState<Open | null>(null);
  const marked = sources ? placeMarks(text, sources.length, done) : text, order = sources ? passagesUsed(text, sources.length) : [];
  // In an answer a new line is meant as one, and "•" marks a list like "-" does.
  const md = marked.replace(/\r\n?/g, "\n").replace(/^([ \t]*)•[ \t]+/gm, "$1- ").replace(/(\S)[ \t]*\n(?=[ \t]*\S)/g, "$1  \n");
  const cites: Cites | undefined = sources && {
    marks: (marks, line, said, key) => (
      <span className="cites" key={key}>{pointsTo(marks).map((p) => {
        const here = `${line}:${key}:${p}`, on = open?.at === here;
        return <button key={p} type="button" className="cite" aria-expanded={on} aria-controls={on ? id : undefined} aria-label={`Where this comes from: ${order.indexOf(p) + 1}`}
          onClick={() => setOpen(on ? null : { line, at: here, p, said })}>{order.indexOf(p) + 1}</button>;
      })}</span>
    ),
    under: (block) => open && open.line === block && sources[open.p] && <From key={open.at} id={id} source={sources[open.p]} said={open.said} onClose={() => setOpen(null)} />,
  };
  return <div className="rp-answer">{blockEls(markdownToDoc(md).content, true, cites)}</div>;
}

interface Open { /** The paragraph or point under which the passage opens. */ line: string; at: string; p: number; said: string }
interface Cites {
  marks(marks: string, block: string, said: string, key: string): ReactNode;
  under(block: string): ReactNode;
}

// `answer`: shown to be read. Otherwise it is a preview of what goes into a note, with the note's headings and links.
function inlineEls(nodes: PMNode[] | undefined, answer: boolean, cites?: Cites, block = ""): ReactNode[] {
  // A statement is looked for within its own line: the words between two line breaks.
  const lines = [""], starts = (nodes || []).map((n) => {
    if (n.type === "hardBreak") { lines.push(""); return [0, 0]; }
    const at = [lines.length - 1, lines[lines.length - 1].length];
    lines[lines.length - 1] += n.text || "";
    return at;
  });
  return (nodes || []).map((n, i) => {
    if (n.type === "hardBreak") return <br key={i} />;
    const [line, from] = starts[i];
    let at = from;
    let el: ReactNode = cites ? (n.text || "").split(/([\ue100-\ue28f]+)/g).map((part, j) => {
      const start = at;
      at += part.length;
      return j % 2 ? cites.marks(part, block, statementAt(lines[line], start), `${i}.${j}`) : part;
    }) : n.text || "";
    for (const m of n.marks || []) {
      if (m.type === "bold") el = answer ? <b>{el}</b> : <strong>{el}</strong>;
      else if (m.type === "italic") el = <em>{el}</em>;
      else if (m.type === "strike") el = <s>{el}</s>;
      else if (m.type === "underline") el = <u>{el}</u>;
      else if (m.type === "highlight") el = <mark>{el}</mark>;
      else if (m.type === "code") el = <code>{el}</code>;
      else if (m.type === "link") {
        const href = String(m.attrs?.href || ""), inApp = href.startsWith("#");
        // An answer may point to the web, not to a screen of this app.
        if (!answer || !inApp) el = <a href={href} target={inApp ? undefined : "_blank"} rel="noopener noreferrer">{el}</a>;
      }
    }
    return <Fragment key={i}>{el}</Fragment>;
  });
}

// Each block finds its own direction, so that Arabic or Hebrew runs from the right with its marks on that side.
// `at` names each block, so that a passage opens under the one its mark stands in.
export function blockEls(nodes: PMNode[] | undefined, answer = false, cites?: Cites, at = ""): ReactNode[] {
  const plain = (s: string) => (cites ? s.replace(MARKS, "") : s);
  // The words of an item stand in the item itself, so that the list sees which way they run.
  const item = (li: PMNode, key: string) => {
    const [first, ...rest] = li.content || [];
    return first?.type === "paragraph" ? <>{inlineEls(first.content, answer, cites, key)}{cites?.under(key)}{blockEls(rest, answer, cites, key)}</> : blockEls(li.content, answer, cites, key);
  };
  return (nodes || []).map((n, i) => {
    const k = n.content, key = `${at}.${i}`;
    const words = (c = k) => inlineEls(c, answer, cites, key);
    const inside = (c = k, under = key) => blockEls(c, answer, cites, under);
    const followed = (el: ReactNode) => <Fragment key={i}>{el}{cites?.under(key)}</Fragment>;
    switch (n.type) {
      case "paragraph": return k?.length ? followed(<p dir="auto">{words()}</p>) : null;
      case "heading": {
        if (answer) return followed(<p className="rp-h" dir="auto">{words()}</p>);
        const H = (`h${Math.min(3, Number(n.attrs?.level) || 1) + 1}`) as "h2";
        return <H key={i} dir="auto">{words()}</H>;
      }
      case "bulletList": return <ul key={i} dir="auto">{(k || []).map((li, j) => <li key={j}>{item(li, `${key}.${j}`)}</li>)}</ul>;
      case "orderedList": return <ol key={i} dir="auto" start={Number(n.attrs?.start) || 1}>{(k || []).map((li, j) => <li key={j}>{item(li, `${key}.${j}`)}</li>)}</ol>;
      case "taskList": return <ul key={i} className="task" dir="auto">{(k || []).map((li, j) => <li key={j}><input type="checkbox" disabled checked={!!li.attrs?.checked} aria-label={li.attrs?.checked ? "Done" : "To do"} />{item(li, `${key}.${j}`)}</li>)}</ul>;
      case "blockquote": return <blockquote key={i} dir="auto">{inside()}</blockquote>;
      case "codeBlock": return <pre key={i} tabIndex={0}><code>{plain((k || []).map((t) => t.text).join(""))}</code></pre>;
      case "horizontalRule": return <hr key={i} />;
      case "table": return (
        <div key={i} className="tableWrapper" tabIndex={0}><table dir="auto"><tbody>{(k || []).map((r, j) => <tr key={j}>{(r.content || []).map((c, x) => (c.type === "tableHeader" ? <th key={x}>{inside(c.content, `${key}.${j}.${x}`)}</th> : <td key={x}>{inside(c.content, `${key}.${j}.${x}`)}</td>))}</tr>)}</tbody></table></div>
      );
      case "collapsible": return <details key={i} open><summary>{words(k?.[0]?.content)}</summary>{cites?.under(key)}{inside(k?.[1]?.content)}</details>;
      case "quoteCard": return <blockquote key={i} dir="auto">{plain(String(n.attrs?.text || ""))}</blockquote>;
      default: return <Fragment key={i}>{inside()}</Fragment>;
    }
  });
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
