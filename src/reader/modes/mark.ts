// `mark`: highlights the sentence being read, without having to select it. The same again takes it off (a number key
// opens one that has a note instead). Both can be taken back.
import type { CommandArg } from "../../lib/commands";
import { canonColor } from "../../lib/palette";
import type { Place } from "../../lib/search";
import type { EngineHighlight, KitApi } from "../kit";
import { lookingAt, selected } from "../passage";
import type { Reader } from "../reader";
import { unitsOf } from "../units";
import { inBlock } from "./eyes";

/** What the aids are on: all of it (the guide's own mark), or a sentence of it (the paragraph the spotlight is on). */
export interface Marked { place: Place; whole: boolean }

/** What to mark: the words or the sentence that came with the command, else what the guide is on, else the sentence at the reading place. */
export function toMark(r: Pick<Reader, "api" | "attention">, arg: CommandArg, now: Marked | null): Place | null {
  const { api } = r;
  if (!api) return null;
  const units = unitsOf(api);
  if (arg.offset === undefined) {
    if (now?.whole) return now.place;
    const eyes = lookingAt(r);
    return units.at(now && (eyes < now.place[0] || eyes >= now.place[1]) ? now.place[0] : eyes, "sentence");
  }
  if (arg.end !== undefined && arg.end > arg.offset) return [arg.offset, arg.end];
  // Pointed at a picture or a table: there is no sentence there.
  const at = inBlock(units, arg.offset);
  return at < 0 ? null : units.at(at, "sentence");
}

const bare = ({ _pos, ...h }: EngineHighlight) => h;

/** Highlights, recolours or clears this place, says so and offers Undo. */
function change(api: KitApi, place: Place, color: string | undefined, toast: Reader["toast"], stray: boolean): boolean {
  const range = api.rangeAt(place[0], place[1]), anchor = range && api.anchorFrom(range);
  if (!anchor) return false;
  const there = api.highlights.find((h) => h._pos && h._pos[0] === anchor.start && h._pos[1] === anchor.end);
  const same = there && (!color || canonColor(there.color) === canonColor(color));
  // Said first: what a colour does ("Added to your questions") may have something better to say. The Undo stays with it.
  if (there && same && there.note && stray) {
    // A number key too many mustn't take a note with it: the highlight opens, where removing it is a button.
    api.openHighlight(there.id);
  } else if (there && same) {
    const gone = bare(there);
    toast("Highlight removed", false, { label: "Undo", stays: true, run: () => { api.putBack(gone); toast("Highlight restored"); } });
    api.remove(there.id);
  } else if (there && color) {
    const { id, color: was } = there;
    toast("Colour changed", false, { label: "Undo", stays: true, run: () => { api.update(id, { color: was }); toast("Change undone"); } });
    api.update(id, { color });
  } else {
    let id = "";
    toast("Highlighted", false, { label: "Undo", stays: true, run: () => { if (!api.get(id)) return; api.remove(id); toast("Highlight undone"); } });
    id = api.add(anchor, { color: color ?? api.colors()[0] }).id;
  }
  return true;
}

/** The command. False when there is nothing to mark. */
export function mark(r: Reader, arg: CommandArg, now: Marked | null): boolean {
  if (!r.api) return false;
  // Words are selected: those are meant.
  if (arg.offset === undefined && selected(r.api)) return r.run("highlight", { color: arg.color });
  const place = toMark(r, arg, now);
  // A colour and no place is a number key.
  return !!place && change(r.api, place, arg.color, r.toast, !!arg.color && arg.offset === undefined);
}
