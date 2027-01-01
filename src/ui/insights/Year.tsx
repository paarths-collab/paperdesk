// The year at a glance: a square for each day, darker for more minutes. One stop for the keyboard; the arrows move
// day by day. Touching a day shows what it was and a button to open it, as a square is too small to aim a thumb at.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent } from "react";
import type { Day } from "../../lib/habit";
import { navigate } from "../router";
import { dayHref, Numbers } from "./charts";
import { calendar, dateOf, daysThisYear, LEVELS, type Cell } from "./logic";
import { longDay, minutesText } from "./words";

/** Weeks shown, by width. */
const weeksFor = () => (window.innerWidth < 640 ? 17 : window.innerWidth < 1000 ? 26 : 52);
const watch = (on: () => void) => { window.addEventListener("resize", on); return () => window.removeEventListener("resize", on); };
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const said = (c: Cell) => `${longDay(c.day)}: ${c.minutes ? minutesText(c.minutes) : "no reading"}`;

export function Year({ days, now }: { days: ReadonlyMap<string, Day>; now: number }) {
  const n = useSyncExternalStore(watch, weeksFor, () => 52);
  const weeks = useMemo(() => calendar(days, n, now), [days, n, now]);
  // Named once, not on every move of the arrows.
  const names = useMemo(() => weeks.map((w) => w.map(said)), [weeks]);
  const today = weeks[n - 1].findLastIndex((c) => !c.future);
  const [at, setAt] = useState<[number, number]>([n - 1, today]);
  useEffect(() => setAt([n - 1, today]), [n, today]);
  const grid = useRef<HTMLDivElement>(null), moved = useRef(false);
  const chosen = weeks[at[0]]?.[at[1]] ?? weeks[n - 1][today];
  useEffect(() => {
    if (moved.current) grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    moved.current = false;
  }, [at]);

  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
    const last = (n - 1) * 7 + today, here = at[0] * 7 + at[1];
    const to = e.key === "Home" ? 0 : e.key === "End" ? last : step ? Math.max(0, Math.min(last, here + step)) : null;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); navigate(dayHref(chosen.day)); return; }
    if (to === null) return;
    e.preventDefault();
    moved.current = true;
    setAt([Math.floor(to / 7), to % 7]);
  };
  // A mouse opens the day at once; a finger first says which day it is on.
  const press = (w: number, d: number, e: MouseEvent) => {
    const touch = (e.nativeEvent as PointerEvent).pointerType === "touch", again = w === at[0] && d === at[1];
    setAt([w, d]);
    if (!touch || again) navigate(dayHref(weeks[w][d].day));
  };

  const months = weeks.map((w, i) => {
    const month = dateOf(w[0].day).getMonth();
    // Only where a month begins, and not so close to the last name that they run into each other.
    return i > 0 && month !== dateOf(weeks[i - 1][0].day).getMonth() && i < n - 2 ? dateOf(w[0].day).toLocaleDateString("en-GB", { month: "short" }) : "";
  });
  const count = daysThisYear(days, now);
  return (
    <section className="in-part" aria-labelledby="in-year">
      <h2 id="in-year">The year</h2>
      <p className="in-say">{count ? `${count} ${count === 1 ? "day" : "days"} with reading this year.` : "No days with reading yet this year."}</p>
      <div className="in-year">
        <div className="in-months" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>{months.map((m, i) => <span key={i}>{m}</span>)}</div>
        <div className="in-grid" role="grid" aria-label={`Calendar of the last ${n} weeks`} ref={grid} onKeyDown={key} style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {WEEKDAYS.map((name, d) => (
            <div key={name} role="row" aria-label={name}>
              {weeks.map((w, i) => {
                const c = w[d], on = i === at[0] && d === at[1];
                return c.future ? <span key={c.day} role="gridcell" aria-disabled="true" />
                  : <span key={c.day} role="gridcell" tabIndex={on ? 0 : -1} aria-selected={on} aria-label={names[i][d]} title={names[i][d]} className={`is-${c.level}`} onClick={(e) => press(i, d, e)} />;
              })}
            </div>
          ))}
        </div>
      </div>
      <p className="in-chosen"><span>{said(chosen)}</span><a className="btn" href={dayHref(chosen.day)}>Open this day</a></p>
      <ul className="in-key" aria-label="What the shades mean">
        {["None", `${LEVELS[0]} to ${LEVELS[1] - 1} min`, `${LEVELS[1]} to ${LEVELS[2] - 1}`, `${LEVELS[2]} to ${LEVELS[3] - 1}`, `${LEVELS[3]} or more`].map((label, level) => <li key={label}><i className={`is-${level}`} aria-hidden="true" />{label}</li>)}
      </ul>
      <Numbers caption="Reading by month" head={["Month", "Days with reading", "Minutes"]} rows={byMonth(days, now)} />
    </section>
  );
}

function byMonth(days: ReadonlyMap<string, Day>, now: number): (string | number)[][] {
  const out = new Map<string, [number, number]>(), from = dateOf(calendar(days, 52, now)[0][0].day).getTime();
  for (const d of days.values()) {
    if (d.ms < 60_000 || dateOf(d.day).getTime() < from) continue;
    const m = d.day.slice(0, 7), row = out.get(m) ?? [0, 0];
    out.set(m, [row[0] + 1, row[1] + d.ms]);
  }
  return [...out].sort(([a], [b]) => b.localeCompare(a)).map(([m, [n, ms]]) => [dateOf(`${m}-01`).toLocaleDateString("en-GB", { month: "long", year: "numeric" }), n, Math.round(ms / 60_000)]);
}
