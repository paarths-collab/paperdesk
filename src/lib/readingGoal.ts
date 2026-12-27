import type { Doc } from "./types";

// Older readers stored the goal only on this device. Once saved on the item,
// even a deliberately cleared goal takes precedence over the legacy value.
export function savedGoal(doc: Pick<Doc, "id" | "goal">): string {
  if (typeof doc.goal === "string") return doc.goal;
  try { return localStorage.getItem(`reader:goal:${doc.id}`) ?? ""; } catch { return ""; }
}
