// Long jobs in small steps: a novel is brought in without freezing the page, can say how far it is, and can be stopped.

/** How far a job is: "Chapter 12 of 60". `total` is 0 while it isn't known yet. */
export interface Progress { text: string; done: number; total: number }

export interface Work {
  say(text: string, done?: number, total?: number): void;
  /** Call this between two steps: it lets the page breathe when it is time, and throws once the job was stopped. */
  step(): Promise<void>;
}

/** The page gets a turn after this long, so scrolling and typing stay smooth. */
const TURN_MS = 24;

/** Gives the browser a turn. Not a timer: those are slowed down to one a second when the tab isn't in front. */
const turn = () => new Promise<void>((done) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); done(); };
  port2.postMessage(0);
});

export function startWork(onProgress?: (p: Progress) => void, signal?: AbortSignal): Work {
  let since = performance.now();
  return {
    say: (text, done = 0, total = 0) => onProgress?.({ text, done, total }),
    async step() {
      signal?.throwIfAborted();
      if (performance.now() - since < TURN_MS) return;
      await turn();
      since = performance.now();
      signal?.throwIfAborted();
    },
  };
}

/** Was the job stopped by the person (rather than failing)? */
export const wasStopped = (e: unknown): boolean => (e as { name?: string } | null)?.name === "AbortError";
