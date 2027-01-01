// Main points of a part and of everything so far, and what an item is about before reading it. The sheet with the main
// points is opened by the reading help (rescue/Rescue.tsx); here are the overview, the made contents list, the offer
// after a section and the card for a finished item.
import { useRef, useState } from "react";
import { useCommand, useReader } from "../reader";
import { Finish } from "./Finish";
import { useContents } from "./kept";
import { useMainPointsOffer } from "./offer";
import { Overview } from "./Overview";

export function Digest() {
  const r = useReader(), [asked, setAsked] = useState(0), saved = useRef(r.doc.progress);
  useCommand("overview", () => {
    if (!r.api) return false;
    setAsked((n) => n + 1);
    r.setSheet("overview");
    return true;
  });
  useContents();
  useMainPointsOffer();
  return <>{r.sheet === "overview" && r.api && <Overview key={asked} saved={saved.current} />}<Finish /></>;
}
