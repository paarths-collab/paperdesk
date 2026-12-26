// Finding the way through an item: contents, bookmarks, section by section, the way back, shortcuts and gestures.
import { useCommand, useReader, type Reader } from "../reader";
import { placeToMark, toggleBookmark } from "./bookmarks";
import { ContentsSheet, inSheet } from "./Contents";
import { BookmarkMarks } from "./Marks";
import { hasHeadings, outlineOf } from "./outline";
import { stepSection } from "./place";
import { ShortcutsSheet } from "./Shortcuts";
import { useGestures } from "./useGestures";
import { WayBack } from "./WayBack";

function step(r: Reader, by: 1 | -1): void {
  if (!r.api || stepSection(r, by)) return;
  r.toast(!hasHeadings(outlineOf(r.api)) ? "This text has no sections to step through" : by > 0 ? "This is the last section" : "You’re at the beginning");
}

export function Navigation() {
  const r = useReader();
  // Studio's drawer answers for itself (ContentsDrawer).
  useCommand("contents", () => (inSheet(r) ? r.setSheet(r.sheet === "contents" ? null : "contents") : false));
  useCommand("shortcuts", () => r.setSheet(r.sheet === "shortcuts" ? null : "shortcuts"));
  useCommand("bookmark", (arg) => { void toggleBookmark(r, placeToMark(r, arg.offset)); });
  useCommand("next-section", () => step(r, 1));
  useCommand("previous-section", () => step(r, -1));
  useGestures();
  return <><ContentsSheet /><ShortcutsSheet /><BookmarkMarks /><WayBack /></>;
}
