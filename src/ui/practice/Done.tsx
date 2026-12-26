// After a sitting: how it went, when the next cards come, and one thing to do next.
import { useEffect, useRef } from "react";
import type { Settings } from "../../lib/types";
import { messageFor } from "../errors";
import { Icon } from "../icons";
import { hrefFor } from "../router";
import { toast } from "../toast";
import { takeBack, useShelf } from "./shelf";
import { comingUp, tally, todays, type Sitting } from "./sitting";
import { cardsText, doneLine, named, nextLine } from "./wording";

export function Done({ sitting: s, settings, onChange, onClose }: { sitting: Sitting; settings: Settings; onChange(s: Sitting): void; onClose(): void }) {
  const shelf = useShelf(), top = useRef<HTMLHeadingElement>(null), t = tally(s), { perDay } = settings.recall, now = Date.now();
  const left = shelf ? todays(shelf.cards, perDay, now).cards.length : 0, next = shelf && comingUp(shelf.cards, perDay, now);
  useEffect(() => { document.documentElement.scrollTop = 0; top.current?.focus(); }, []);
  async function undo() {
    try {
      const before = await takeBack(s);
      if (before) onChange(before);
    } catch (e) { toast(`Couldn’t undo that. ${messageFor(e)}`, true); }
  }
  return (
    <main className="wrap page practice" aria-busy={!shelf}>
      <section className="pr-now pr-done">
        {t.asked > 0 && <span className="pr-tickmark" aria-hidden="true"><Icon name="check" /></span>}
        <h1 ref={top} tabIndex={-1}>{t.asked ? "Done." : "That’s all for now."}{t.asked > 0 && <> <span>{doneLine(t)}</span></>}</h1>
        {/* All of this comes in one piece, so no button moves away from under a finger. */}
        {shelf && <>
          {left > 0 && <p>{cardsText(left)} {left === 1 ? "waits" : "wait"} until you feel like it.</p>}
          {!left && next && <p>{nextLine(next)}</p>}
          {shelf.goOn && <>
            <p className="pr-idea">You were reading {named(shelf.goOn.title, 90)}.</p>
            <a className="btn primary pr-go" href={hrefFor.read(shelf.goOn.id)}>Go on reading</a>
            <a className="btn ghost pr-go" href={hrefFor.read(shelf.goOn.id, { do: "teach" })}>Explain it back</a>
          </>}
          <p className="btns">
            <button className="btn" type="button" onClick={onClose}>Back to Practice</button>
            {s.steps.length > 0 && <button className="btn ghost" type="button" onClick={undo}><Icon name="undo" />Undo the last one</button>}
          </p>
        </>}
      </section>
    </main>
  );
}
