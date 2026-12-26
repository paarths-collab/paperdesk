// Highlighting the sentence in view: one tap uses the first colour, a second one opens the others with what they
// mean, and what was just done can be taken back.
import { useEffect, useRef, useState } from "react";
import { labelOf } from "../../lib/meanings";
import { canonColor } from "../../lib/palette";
import type { EngineHighlight } from "../kit";
import { useKitEvent, useReader } from "../reader";
import { Icon } from "../shared";
import type { Step } from "./steps";

export interface Marks {
  /** The highlight on this whole sentence, if there is one. */
  mine: EngineHighlight | null;
  /** The colours are open. */
  open: boolean;
  setOpen(v: boolean): void;
  /** The highlights changed while this sentence was in view. */
  touched: boolean;
  /** And that was done here, so Undo takes back just that. */
  undoable: boolean;
  /** Highlights the sentence, or changes the colour it has. Without a colour: the first one, then the choice of others. */
  mark(color?: string): void;
  clear(): void;
}

export function useMarks(step: Step | null): Marks {
  const { api, settings, toast } = useReader(), ours = useRef(false);
  // Both are about one sentence: with the next one in view they are over.
  const [openAt, setOpenAt] = useState<Step | null>(null), [change, setChange] = useState<{ step: Step | null; ours: boolean } | null>(null);
  const open = !!step && openAt === step, touched = !!change && change.step === step, setOpen = (v: boolean) => setOpenAt(v ? step : null);
  useEffect(() => { setOpenAt(null); setChange(null); }, [step]);
  useKitEvent("op", () => setChange({ step, ours: ours.current }));
  const words = step?.stop.kind === "text" ? step : null;
  const mine = (words && api?.highlights.filter((h) => h._pos && h._pos[0] <= words.start && h._pos[1] >= words.end).sort((a, b) => a.end - a.start - (b.end - b.start))[0]) || null;
  const doing = (fn: () => void) => { ours.current = true; fn(); ours.current = false; setOpen(false); };
  return {
    mine, open, setOpen, touched, undoable: touched && change.ours,
    mark(color) {
      const range = words && api?.rangeAt(words.start, words.end), anchor = range && api!.anchorFrom(range);
      if (!anchor) toast("There is no sentence to highlight here.");
      else if (!mine) doing(() => api!.add(anchor, { color: color ?? settings.colors[0] }));
      else if (!color) setOpen(!open);
      else if (canonColor(mine.color) !== canonColor(color)) doing(() => api!.update(mine.id, { color }));
      else setOpen(false);
    },
    clear() {
      if (!mine) return;
      const gone = { ...mine };
      setOpen(false);
      api!.remove(gone.id);
      toast("Highlight removed", false, { label: "Undo", run: () => api!.putBack(gone) });
    },
  };
}

/** Highlight, or what the sentence is highlighted as; with the colours above it when they are asked for. */
export function MarkButton({ marks }: { marks: Marks }) {
  const { settings } = useReader(), { mine, open } = marks, color = canonColor(mine?.color ?? settings.colors[0]), label = mine ? labelOf(mine.color, settings.meanings) : "Highlight";
  return (
    <span className="fw-mark">
      {open && <Colours marks={marks} />}
      <button type="button" className="rx-btn is-quiet" aria-label={mine ? `Highlighted: ${label}. Change it` : "Highlight this sentence"} aria-expanded={mine ? open : undefined} onClick={() => marks.mark()}>
        <span className={`fw-swatch${mine ? " is-on" : ""}`} style={{ "--sw": `var(--sw-${color})` } as React.CSSProperties} /><span className="fw-name">{label}</span>
      </button>
    </span>
  );
}

function Colours({ marks }: { marks: Marks }) {
  const { settings } = useReader(), { mine } = marks, box = useRef<HTMLDivElement>(null);
  // The keyboard goes along: into the colours, and back to where it was.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("[aria-pressed=true], button")?.focus({ preventScroll: true });
    return () => before?.focus({ preventScroll: true });
  }, []);
  /** The arrows go from colour to colour here, not from sentence to sentence. */
  function onKeyDown(e: React.KeyboardEvent) {
    const by = { ArrowDown: 2, ArrowUp: -2, ArrowRight: 1, ArrowLeft: -1 }[e.key], all = [...box.current!.querySelectorAll("button")];
    if (!by || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault(); e.stopPropagation();
    all[Math.max(0, Math.min(all.length - 1, all.indexOf(document.activeElement as HTMLButtonElement) + by))].focus();
  }
  return (
    <div className="fw-colours" role="group" aria-label="What this highlight is" ref={box} onKeyDown={onKeyDown}>
      {settings.colors.map((c) => (
        <button key={c} type="button" aria-pressed={!!mine && canonColor(mine.color) === canonColor(c)} onClick={() => marks.mark(c)}>
          <span className="fw-swatch is-on" style={{ "--sw": `var(--sw-${canonColor(c)})` } as React.CSSProperties}><Icon name="check" /></span><span className="fw-name">{labelOf(c, settings.meanings)}</span>
        </button>
      ))}
      <button type="button" className="fw-off" onClick={marks.clear}><Icon name="x" /><span className="fw-name">Take it off</span></button>
    </div>
  );
}
