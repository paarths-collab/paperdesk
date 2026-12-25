// The same item can be open in two windows at once. Only the one that was touched last counts its minutes, so a
// quarter of an hour never becomes half an hour. The windows tell each other over a channel of this browser.
const CHANNEL = "paperdesk:reading";
/** A window that has said nothing for this long isn't being read any more. */
const QUIET_MS = 3000;
const TOUCHES = ["wheel", "touchstart", "touchmove", "pointerdown", "pointermove", "keydown"] as const;

interface Said { docId: string; id: string; touched: number }
export interface Turn {
  /** Says that this window is being read, and answers whether its time counts. */
  take(): boolean;
  stop(): void;
}

export function takeTurns(docId: string, win: Pick<Window, "addEventListener" | "removeEventListener"> = window, now: () => number = Date.now): Turn {
  const id = Math.random().toString(36).slice(2);
  const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(CHANNEL);
  let touched = now(), other: (Said & { at: number }) | null = null;
  const touch = () => { touched = now(); };
  const reading = () => !!other && now() - other.at <= QUIET_MS;
  TOUCHES.forEach((k) => win.addEventListener(k, touch, { passive: true, capture: true }));
  if (channel) channel.onmessage = (e: MessageEvent<Said>) => {
    const said = e.data;
    if (said?.docId !== docId) return;
    // With more than two, the one touched last is the one to give way to.
    if (!other || !reading() || said.id === other.id || said.touched >= other.touched) other = { ...said, at: now() };
  };
  return {
    take() {
      channel?.postMessage({ docId, id, touched } satisfies Said);
      return !other || !reading() || touched > other.touched || (touched === other.touched && id > other.id);
    },
    stop() { TOUCHES.forEach((k) => win.removeEventListener(k, touch, { capture: true })); channel?.close(); },
  };
}
