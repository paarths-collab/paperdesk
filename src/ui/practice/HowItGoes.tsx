// How practice is going: two sentences and five small bars, closed until someone wants to know. No streaks, no marks.
import { useMemo } from "react";
import { dayStart, daysLater } from "../../lib/recall";
import type { Card } from "../../lib/types";
import { Icon } from "../icons";
import { rememberedLine, stagesLine, weeks, type Week } from "./going";

const day = (at: number, long?: boolean) => new Date(at).toLocaleDateString(undefined, { day: "numeric", month: long ? "long" : "short" });

export function HowItGoes({ cards, now }: { cards: Card[]; now: number }) {
  const today = dayStart(now), all = useMemo(() => weeks(cards, today + 1), [cards, today]);
  return (
    <details className="pr-fold">
      <summary className="pr-row"><span>How it’s going</span><Icon name="chevron" /></summary>
      <p>{stagesLine(cards)}</p>
      <p>{rememberedLine(cards, now)}</p>
      {all.some((w) => w.asked) && <Weeks all={all} />}
    </details>
  );
}

/** A bar for each week: how many of the answers were right. The numbers stand on the bars, so nothing depends on seeing their height. */
function Weeks({ all }: { all: Week[] }) {
  return (
    <figure className="pr-weeks">
      <figcaption>Remembered, week by week</figcaption>
      <ul>
        {all.map((w, i) => {
          const name = i === all.length - 1 ? "This week" : i === all.length - 2 ? "Last week" : day(w.start), span = `${day(w.start, true)} to ${day(daysLater(w.start + 1, 6), true)}`;
          return (
            <li key={w.start} title={span}>
              <b>{w.asked ? <>{w.right} <span>of {w.asked}</span></> : <><span aria-hidden="true">–</span><span className="sr">nothing asked</span></>}</b>
              <i aria-hidden="true" className={w.asked ? undefined : "is-none"}><i style={{ height: `${w.asked ? (w.right / w.asked) * 100 : 0}%` }} /></i>
              <span>{i < all.length - 2 && <span className="sr">week of </span>}{name}</span>
            </li>
          );
        })}
      </ul>
    </figure>
  );
}
