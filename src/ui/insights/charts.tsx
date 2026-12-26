// The small pictures of Insights, drawn in HTML and CSS in the app's colours, each with its numbers as a table.
// Two things are told apart by pattern as well as colour (solid against striped or outlined), so nobody has to see
// the colours. What a mark says is shown under the picture on hover, tap and keyboard focus.
import { useState } from "react";
import { hrefFor } from "../router";

export function Numbers({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="in-numbers">
      <summary>Show as numbers</summary>
      <table>
        <caption className="sr">{caption}</caption>
        <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={String(r[0])}>{r.map((c, i) => (i ? <td key={i}>{c}</td> : <th key={i} scope="row">{c}</th>))}</tr>)}</tbody>
      </table>
    </details>
  );
}

export interface Column {
  key: string;
  /** Under the column. */
  label: string;
  /** Above it ("" = nothing). */
  value: string;
  /** From the bottom up. */
  parts: { n: number; look: "solid" | "striped" | "hollow" }[];
  /** All of it in words: for the line under the picture and for screen readers. */
  says: string;
  /** Where pressing it leads; without one it only shows what it says. */
  href?: string;
}

export function Columns({ name, columns, most, goal, hint }: { name: string; columns: Column[]; most: number; goal?: number; hint: string }) {
  const [shown, setShown] = useState("");
  const top = Math.max(most, goal ?? 0, 1);
  return (
    <div className="in-chart">
      <div className="in-plot">
        {!!goal && <div className="in-goal" aria-hidden="true" style={{ bottom: `calc(var(--in-under) + ${goal / top} * var(--in-tall))` }} />}
        <ul className="in-columns" aria-label={name}>
          {columns.map((c) => {
            // The button lies over the column, so that its name can say it all without the few letters drawn in it.
            const look = { className: "in-hit", "aria-label": c.says, title: c.says, onPointerEnter: () => setShown(c.says), onFocus: () => setShown(c.says) };
            return (
              <li key={c.key}>
                <span className="in-stack" aria-hidden="true">
                  <b>{c.value}</b>
                  {[...c.parts].reverse().map((p) => p.n > 0 && <i key={p.look} className={`is-${p.look}`} style={{ height: `calc(${p.n / top} * var(--in-tall))` }} />)}
                </span>
                <span className="in-label" aria-hidden="true">{c.label}</span>
                {c.href ? <a href={c.href} {...look} /> : <button type="button" {...look} onClick={() => setShown(c.says)} />}
              </li>
            );
          })}
        </ul>
      </div>
      <p className="in-read" aria-hidden="true">{shown || hint}</p>
    </div>
  );
}

export const Key = ({ items }: { items: [look: string, label: string][] }) => (
  <ul className="in-key">{items.map(([look, label]) => <li key={label}><i className={`is-${look}`} aria-hidden="true" />{label}</li>)}</ul>
);

export const dayHref = (day: string) => hrefFor.insights({ day });
