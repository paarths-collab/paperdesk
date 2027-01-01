// ⌘K, or Ctrl + K, opens the quick switch from any screen. Only the key is listened for here; the rest is loaded when
// it is wanted.
import { useEffect, useRef, useState, type ComponentType } from "react";
import { keyLabel, pressed } from "../../lib/commands";
import { toast } from "../toast";

export const JUMP_KEY = keyLabel("mod+k");
const OPEN = "reader:jump";
/** Opens the quick switch, for a button. */
export const openJump = () => window.dispatchEvent(new Event(OPEN));

/** On a keyboard without Latin letters the K is known by its place. */
export const isJumpKey = (e: Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">) =>
  pressed({ key: e.code === "KeyK" && !/^[a-z]$/i.test(e.key) ? "k" : e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, shiftKey: e.shiftKey }) === "mod+k";

/** Whether the key means something else where the focus is: a link in a note, or words typed while reading. */
function taken(target: EventTarget | null, reading: boolean): boolean {
  const el = target instanceof Element ? target : null;
  return !!el?.closest('[contenteditable]:not([contenteditable="false"])') || (reading && !!el?.closest("input, textarea, select")) || !!document.querySelector('[aria-modal="true"], dialog[open]');
}

type Switch = ComponentType<{ onClose: () => void }>;
let loaded: Promise<Switch> | null = null;
const load = () => (loaded ??= import("./QuickSwitch").then((m) => m.default, (e) => { loaded = null; throw e; }));

export function QuickKey({ reading }: { reading: boolean }) {
  const [open, setOpen] = useState<{ Switch: Switch } | null>(null), read = useRef(reading);
  useEffect(() => { read.current = reading; }, [reading]);
  useEffect(() => {
    let here = true;
    const show = () => load().then((Switch) => { if (here) setOpen({ Switch }); }, () => toast("This couldn’t be loaded. Check your connection and try again.", true));
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !isJumpKey(e) || taken(e.target, read.current)) return;
      e.preventDefault();
      void show();
    };
    window.addEventListener("keydown", key);
    window.addEventListener(OPEN, show);
    return () => { here = false; window.removeEventListener("keydown", key); window.removeEventListener(OPEN, show); };
  }, []);
  return open && <open.Switch onClose={() => setOpen(null)} />;
}
