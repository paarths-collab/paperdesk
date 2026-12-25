// What can be done with a highlight from the list: go there, write a note or a tag, open what came of it, find it
// again when the text has changed, or remove it.
import { useMemo, useRef } from "react";
import { keyTerms } from "../../lib/gist";
import { findQuote } from "../../lib/quotes";
import type { Place } from "../../lib/search";
import type { Highlight } from "../../lib/types";
import { short, type KitApi } from "../kit";
import { useReader } from "../reader";
import { unitsOf } from "../units";

export interface Doings {
  go(h: Highlight): void;
  /** Saves a change and says so; false when the text isn't on the page yet. */
  change(h: Highlight, patch: Partial<Highlight>, said: string): boolean;
  notepad(h: Highlight): void;
  open(made: { card?: string; task?: string }): void;
  searchFor(h: Highlight): void;
  remove(h: Highlight): void;
}
export interface Ways {
  /** Before going to a place on the page: a panel that covers the text gets out of the way. */
  onJump(): void;
  toNotepad(h: Highlight): void;
  /** Opens Search with these words in it. */
  onSearch(words: string): void;
}

/** Clears the way to the text and to the bars at its foot: a panel that covers them closes. */
export function useStepAside(onJump: () => void): () => void {
  const { panel } = useReader();
  return () => { onJump(); if (panel.placement === "sheet") panel.close(); };
}

/** Where the focus goes when what was pressed is gone. */
export const focusList = () => document.getElementById("rp-panel-highlights")?.focus({ preventScroll: true });

/** The place that comes closest to words that have changed: where most of them still stand, or the sentence that has some of them. */
function closest(api: KitApi, h: Highlight): Place | null {
  const at = findQuote(api.text(), h.text, h.start), sentence = at && at[1] - at[0] < h.text.length * 0.8 && unitsOf(api).at(at[0], "sentence");
  return sentence && sentence[0] <= at[0] && sentence[1] >= at[1] ? sentence : at;
}

/** The same object all the time, so the list is only drawn again when something in it changes. */
export function useDoings({ onJump, toNotepad, onSearch }: Ways): Doings {
  const r = useReader(), { api, toast } = r, aside = useStepAside(onJump);
  /** The closest place is shown, and can be marked instead. */
  const lookFor = (api: KitApi, h: Highlight) => {
    const at = closest(api, h), range = at && api.rangeAt(at[0], at[1]), anchor = range && api.anchorFrom(range);
    if (!at || !anchor) { onSearch(keyTerms(h.text, 1)[0] ?? short(h.text, 40)); return; }
    aside();
    api.revealRange(at[0], at[1]);
    r.offer({ id: "after-found", icon: "search", text: "Is this the place?", detail: `You marked “${short(h.text, 90)}”`, priority: 5, actions: [{ label: "Mark it here", run: () => { api.update(h.id, anchor); toast("Marked here again"); } }] });
  };
  const now: Doings = {
    go: (h) => { onJump(); api?.scrollTo(h.id); },
    change: (h, patch, said) => {
      if (!api) { toast("The article is still opening. Try again in a moment."); return false; }
      api.update(h.id, patch);
      toast(said);
      return true;
    },
    notepad: toNotepad,
    open: (made) => r.emit("made", made),
    searchFor: (h) => { if (api) lookFor(api, h); },
    remove: (h) => {
      if (!api) return;
      api.remove(h.id);
      focusList();
      toast("Highlight removed", false, { label: "Undo", run: () => { api.putBack(h); toast("Highlight restored"); } });
    },
  };
  const latest = useRef(now);
  latest.current = now;
  return useMemo<Doings>(() => ({
    go: (h) => latest.current.go(h), change: (h, patch, said) => latest.current.change(h, patch, said), notepad: (h) => latest.current.notepad(h),
    open: (made) => latest.current.open(made), searchFor: (h) => latest.current.searchFor(h), remove: (h) => latest.current.remove(h),
  }), []);
}
