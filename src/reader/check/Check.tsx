// "Do you remember it?" The command opens a window with three short steps: in your own words, the main points, and
// questions when they are wanted; or the flashcards of this item that are due. After a section it can ask one question
// at the bottom of the page (Quick.tsx). Testing yourself is the strongest way to remember, so it is made short and
// kind: try first, then look. With the text "due" the command asks those flashcards, with "questions" it begins there.
// "teach" (explain it back) is the same window, begun at one's own words and worded for it.
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { sectionHere } from "../passage";
import { useCommand, useReader, type CommandArg } from "../reader";
import { spotNow } from "./part";
import { AfterSection } from "./Quick";
import type { Memory, Opening } from "./useCheck";
import { keptDrafts } from "./save";
import { useVoice } from "./voice";
import { CheckWindow } from "./Window";

export function Check() {
  const r = useReader(), voice = useVoice(), [opening, setOpening] = useState<Opening | null>(null), asked = useRef(new Set<number>());
  const memory = useRef<Memory>({ visit: null, drafts: new Map(), reading: null, back: null }), from = useRef<Element | null>(null);

  // What was being written when the app was closed is there again.
  useLayoutEffect(() => {
    const m = memory.current;
    m.reading = keptDrafts(r.doc.id).then((drafts) => { m.drafts = drafts; }, () => {}).then(() => { m.reading = null; });
  }, [r.doc.id]);

  const start = (arg: CommandArg, what: Opening["ask"]) => {
    const { api } = r;
    if (!api) return false;
    // Pressed while looking at a passage: back to the question that is still waiting.
    const open = arg.offset === undefined && !arg.text;
    if (open && memory.current.back) { memory.current.back(); return true; }
    const spot = spotNow(r, arg), section = sectionHere(r, spot.at);
    voice.hold(); // (after looking where it is)
    if (section) asked.current.add(section.start);
    from.current = document.activeElement;
    setOpening((o) => ({ n: (o?.n ?? 0) + 1, spot, ask: what, open }));
    r.setSheet("check");
    return true;
  };
  useCommand("check", (arg) => start(arg, arg.text === "due" || arg.text === "questions" ? arg.text : ""));
  useCommand("teach", (arg) => start(arg, "teach"));
  /** The window gives the focus back itself, but not after a trip to the text in between. */
  const end = useCallback(() => {
    setOpening(null);
    voice.leave();
    if (document.activeElement === document.body && from.current?.isConnected) (from.current as HTMLElement).focus?.({ preventScroll: true });
  }, [voice]);
  return (
    <>
      {opening && r.api && <CheckWindow key={opening.n} opening={opening} memory={memory} voice={voice} onEnd={end} />}
      <AfterSection asked={asked} busy={!!opening} voice={voice} />
    </>
  );
}
