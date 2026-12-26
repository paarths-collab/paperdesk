// The pieces every settings section is made of.
import type { ReactNode } from "react";

export function Section({ id, title, children, lead }: { id?: string; title: string; lead?: string; children: ReactNode }) {
  return (
    <section className="set" id={id} aria-labelledby={id ? `${id}-h` : undefined}>
      <h2 id={id ? `${id}-h` : undefined}>{title}</h2>
      {lead && <p className="muted lead-s">{lead}</p>}
      {children}
    </section>
  );
}

/** One setting: what it is, and the control for it. `col` puts a big control below the words. */
export function Row({ name, about, col, children }: { name: string; about?: ReactNode; col?: boolean; children?: ReactNode }) {
  return (
    <div className={`set-row${col ? " col" : ""}`}>
      <div><b>{name}</b>{about && <p className="muted">{about}</p>}</div>
      {children}
    </div>
  );
}

export function Switch({ name, on, onChange }: { name: string; on: boolean; onChange(v: boolean): void }) {
  return <button type="button" className="switch" aria-pressed={on} aria-label={name} onClick={() => onChange(!on)} />;
}

/** A few choices side by side, one of them picked. */
export function Choice<T extends string | number>({ name, value, options, onPick }: { name: string; value: T; options: readonly (readonly [T, string])[]; onPick(v: NoInfer<T>): void }) {
  return (
    <div className="seg" role="group" aria-label={name}>
      {options.map(([v, label]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onPick(v)}>{label}</button>)}
    </div>
  );
}
