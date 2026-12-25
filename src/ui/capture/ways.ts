// The ways to go on after saving: the same four in the browser extension, the share menu and links (?then=).
import { hrefFor } from "../router";

export const WAYS = ["read", "listen", "sentence", "later"] as const;
export type Way = (typeof WAYS)[number];

export const WAY: Record<Way, { label: string; icon: string }> = {
  read: { label: "Read now", icon: "book" },
  listen: { label: "Listen", icon: "headphones" },
  sentence: { label: "One sentence at a time", icon: "sentence" },
  later: { label: "Save for later", icon: "bookmark" },
};

export const wayOf = (value: string | null): Way | null => WAYS.find((w) => w === value) ?? null;

/** The item, opened in that way. */
export const hrefIn = (way: Way, id: string) => hrefFor.read(id, way === "listen" || way === "sentence" ? { do: way } : undefined);
