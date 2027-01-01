// One quiet line on Home, only while something new has arrived by email.
import { waitingLettersHere } from "../lib/mail/senders";
import { useLive } from "./deps";
import { hrefFor } from "./router";

export function LettersLine() {
  const n = useLive(() => waitingLettersHere().then((w) => new Set(w.map((x) => x.sender)).size).catch(() => 0), [], 0);
  return n > 0 ? <p className="muted"><a href={hrefFor.letters()}>{n === 1 ? "A letter is waiting for you" : `Letters from ${n} senders are waiting for you`}</a></p> : null;
}
