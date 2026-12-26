// “Tagging 300 of 1,000”: said only when a change to many takes more than a second.
import { useCallback, useState } from "react";
import type { Told } from "./changes";

const WAIT = 1000;
const n = (x: number) => x.toLocaleString("en-GB");

export function useCounting() {
  const [line, setLine] = useState("");
  const run = useCallback(async <T,>(verb: string, work: (told: Told) => Promise<T>): Promise<T> => {
    let at = `${verb}…`, slow = false;
    const timer = setTimeout(() => { slow = true; setLine(at); }, WAIT);
    try {
      return await work((done, total) => { at = `${verb} ${n(done)} of ${n(total)}`; if (slow) setLine(at); });
    } finally {
      clearTimeout(timer);
      setLine("");
    }
  }, []);
  return { line, run };
}
