// “Say it” in the window of a check: what is said goes to the part it was said about, also when another part has been
// chosen by the time the words arrive.
import { useRef } from "react";
import type { Hold } from "../../lib/aiHold";
import { join } from "../../lib/teach";
import { useReader } from "../reader";
import { useSay, type Say } from "../voiceNote/useSay";
import type { Check } from "./useCheck";

export function useDictated(c: Check, lang: string, hold: Hold): Say {
  const { doc } = useReader(), about = useRef(c.part?.kind);
  const say = useSay((words) => c.write((t) => join(t, words), about.current), { lang, hold, docId: doc.id });
  return { ...say, start: () => { about.current = c.part?.kind; say.start(); } };
}
