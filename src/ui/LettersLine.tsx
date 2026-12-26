// One quiet line on Home, only while something new has arrived by email.
import { waitingLettersHere } from "../lib/mail/senders";
import { useLive } from "./deps";
import { hrefFor } from "./router";

export function LettersLine() {
  const n = useLive(() => waitingLettersHere().then((w) => new Set(w.map((x) => x.sender)).size).catch(() => 0), [], 0);
  return n > 0 ? <p className="muted"><a href={hrefFor.letters()}>{n === 1 ? "A new sender wrote to you" : `${n} new senders wrote to you`}</a></p> : null;
}
