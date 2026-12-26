// What the player and the voice sheet say.
import { inMinutes } from "../../lib/reading";
import type { NarrationState } from "../kit";
import { langName } from "./language";

export const rateSaid = (rate: number) => `${+rate.toFixed(2)}×`;
/** "12 min left", or when it stops by itself. */
export function timeSaid(s: NarrationState): string {
  if (s.stopsIn === "section") return "This section only";
  return s.stopsIn !== null ? `Stops in ${s.stopsIn} min` : `${inMinutes(s.minutesLeft)} left`;
}

/** Why nothing is heard, in words that help. Null when there is a voice. */
export function whySilent(s: Pick<NarrationState, "silent">, lang: string): { text: string; detail: string } | null {
  const name = langName(lang);
  if (s.silent === "language") return { text: `This device has no ${name} voice.`, detail: "You can add one in its settings, or follow along silently." };
  if (s.silent === "online") return { text: `The ${name} voice here works over the internet.`, detail: "It sends the text to the company that makes it." };
  if (s.silent === "voice") return { text: "Reading aloud doesn’t work in this browser.", detail: "The words are marked instead, so you can follow along." };
  return null;
}
