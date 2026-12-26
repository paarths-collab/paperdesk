import { Fragment, type ReactNode } from "react";
import { markdownToDoc, type PMNode } from "../lib/notesMarkdown";
import "./answer.css";

/**
 * An answer from the AI. It is written in Markdown, read by the notes' own reader and drawn as elements: nothing from
 * the answer becomes HTML.
 */
export function Answer({ text }: { text: string }) {
  // In an answer a new line is meant as one, and "•" marks a list like "-" does.
  const md = text.replace(/\r\n?/g, "\n").replace(/^([ \t]*)•[ \t]+/gm, "$1- ").replace(/(\S)[ \t]*\n(?=[ \t]*\S)/g, "$1  \n");
  return <div className="rp-answer">{blockEls(markdownToDoc(md).content, true)}</div>;
}

// `answer`: shown to be read. Otherwise it is a preview of what goes into a note, with the note's headings and links.
function inlineEls(nodes: PMNode[] | undefined, answer: boolean): ReactNode[] {
  return (nodes || []).map((n, i) => {
    if (n.type === "hardBreak") return <br key={i} />;
    let el: ReactNode = n.text || "";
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
export function blockEls(nodes: PMNode[] | undefined, answer = false): ReactNode[] {
  // The words of an item stand in the item itself, so that the list sees which way they run.
  const item = (li: PMNode) => {
    const [first, ...rest] = li.content || [];
    return first?.type === "paragraph" ? <>{inlineEls(first.content, answer)}{blockEls(rest, answer)}</> : blockEls(li.content, answer);
  };
  return (nodes || []).map((n, i) => {
    const k = n.content;
    switch (n.type) {
      case "paragraph": return k?.length ? <p key={i} dir="auto">{inlineEls(k, answer)}</p> : null;
      case "heading": {
        if (answer) return <p key={i} className="rp-h" dir="auto">{inlineEls(k, answer)}</p>;
        const H = (`h${Math.min(3, Number(n.attrs?.level) || 1) + 1}`) as "h2";
        return <H key={i} dir="auto">{inlineEls(k, answer)}</H>;
      }
      case "bulletList": return <ul key={i} dir="auto">{(k || []).map((li, j) => <li key={j}>{item(li)}</li>)}</ul>;
      case "orderedList": return <ol key={i} dir="auto" start={Number(n.attrs?.start) || 1}>{(k || []).map((li, j) => <li key={j}>{item(li)}</li>)}</ol>;
      case "taskList": return <ul key={i} className="task" dir="auto">{(k || []).map((li, j) => <li key={j}><input type="checkbox" disabled checked={!!li.attrs?.checked} aria-label={li.attrs?.checked ? "Done" : "To do"} />{item(li)}</li>)}</ul>;
      case "blockquote": return <blockquote key={i} dir="auto">{blockEls(k, answer)}</blockquote>;
      case "codeBlock": return <pre key={i} tabIndex={0}><code>{(k || []).map((t) => t.text).join("")}</code></pre>;
      case "horizontalRule": return <hr key={i} />;
      case "table": return (
        <div key={i} className="tableWrapper" tabIndex={0}><table dir="auto"><tbody>{(k || []).map((r, j) => <tr key={j}>{(r.content || []).map((c, x) => (c.type === "tableHeader" ? <th key={x}>{blockEls(c.content, answer)}</th> : <td key={x}>{blockEls(c.content, answer)}</td>))}</tr>)}</tbody></table></div>
      );
      case "collapsible": return <details key={i} open><summary>{inlineEls(k?.[0]?.content, answer)}</summary>{blockEls(k?.[1]?.content, answer)}</details>;
      case "quoteCard": return <blockquote key={i} dir="auto">{String(n.attrs?.text || "")}</blockquote>;
      default: return <Fragment key={i}>{blockEls(k, answer)}</Fragment>;
    }
  });
}
