// "5 from your reading": one quiet line that opens the day's passages. It is there only while some are unseen.
import { lazy, Suspense, useState } from "react";
import { todaysPick } from "../../lib/daily";
import { useLive } from "../../lib/useLive";
import { Icon } from "../icons";
import { dailyLine } from "./daily-words";
import "./daily-line.css";

const DailyCards = lazy(() => import("./DailyCards"));

export function DailyLine({ rev }: { rev?: unknown }) {
  const today = useLive(() => todaysPick().catch(() => null), [rev], null);
  const [open, setOpen] = useState(false);
  const all = today?.list.length ?? 0, seen = today?.list.filter((h) => today.seen.has(h.id)).length ?? 0;
  if (!open && (!all || seen >= all)) return null;
  return (
    <>
      {all > 0 && seen < all && (
        <button type="button" className="daily-line" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <Icon name="marker" /><span>{dailyLine(all, seen)}</span><Icon name="chevron" />
        </button>
      )}
      {open && <Suspense fallback={null}><DailyCards onClose={() => setOpen(false)} /></Suspense>}
    </>
  );
}
