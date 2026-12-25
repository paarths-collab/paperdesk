// What one of the sheets (Flashcard, Action, Look up) is about: a passage, and what there already is of it.
import type { Card, Highlight, Task } from "../../lib/types";
import type { Passage } from "./make";

export interface Subject {
  /** Another number each time a sheet is opened, so it starts afresh. */
  n: number;
  p: Passage;
  h: Highlight | null;
  card?: Card;
  task?: Task;
}
