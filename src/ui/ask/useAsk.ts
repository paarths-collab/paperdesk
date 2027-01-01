// The state of one question on its way: what is being looked through, what was found, the answer as it is written.
import { useCallback, useEffect, useRef, useState } from "react";
import { problemOf, type Problem } from "../AiTask";
import { remember } from "./history";
import { runAsk, type Asked, type Running } from "./run";

export interface Asking {
  busy: boolean;
  looked: number;
  of: number;
  asked: Asked | null;
  problem: Problem | null;
}
const IDLE: Asking = { busy: false, looked: 0, of: 0, asked: null, problem: null };

export function useAsk(first: Asked | null = null) {
  const [state, setState] = useState<Asking>({ ...IDLE, asked: first });
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);

  const run = useCallback(async (input: Pick<Running, "q" | "ids" | "send" | "model">) => {
    ctl.current?.abort();
    const mine = (ctl.current = new AbortController());
    const set = (patch: Partial<Asking>) => { if (!mine.signal.aborted) setState((s) => ({ ...s, ...patch })); };
    setState({ ...IDLE, busy: true });
    let found: Asked | null = null;
    try {
      const asked = await runAsk({
        ...input, signal: mine.signal,
        onLook: (looked, of) => { if (looked % 10 === 0 || looked === of) set({ looked, of }); },
        onFound: (a) => { found = a; set({ asked: a }); },
        onText: (answer) => set({ asked: { ...found!, answer } }),
      });
      set({ busy: false, asked });
      await remember(asked).catch(() => {}); // an answer that can't be kept is still an answer
      return mine.signal.aborted ? null : asked;
    } catch (e) {
      // What was found stays on the screen, without half an answer under it.
      const problem = problemOf(e);
      if (!mine.signal.aborted) setState((s) => ({ ...s, busy: false, problem, asked: s.asked && { ...s.asked, answer: "" } }));
      return null;
    }
  }, []);
  const stop = useCallback(() => { ctl.current?.abort(); setState((s) => ({ ...s, busy: false, asked: s.asked && { ...s.asked, sent: false, answer: "" } })); }, []);
  const show = useCallback((asked: Asked | null) => { ctl.current?.abort(); setState({ ...IDLE, asked }); }, []);
  return { ...state, run, stop, show };
}
