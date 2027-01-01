import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { Mode, Settings } from "../lib/types";
import { DEFAULT_SETTINGS, getSettings, setSettings, useLive } from "./deps";
import { Icon } from "./icons";
import { toast } from "./toast";
import { messageFor } from "./errors";

/** The saved settings, or null until they have loaded (so nothing is applied from defaults by mistake). */
/** The `lang` for a title or a quote in a list: the item's, when it isn't the interface's own language. */
export const otherLang = (lang?: string) => (lang && !/^en(-|$)/i.test(lang) ? lang : undefined);

export function useLoadedSettings(): Settings | null {
  return useLive<Settings | null>(() => getSettings(), [], null);
}

export function useSettings(): Settings {
  return useLoadedSettings() ?? DEFAULT_SETTINGS;
}

export async function saveSettings(patch: Partial<Settings>) {
  try {
    await setSettings(patch);
  } catch (err) {
    toast(`Couldn’t save that setting. ${messageFor(err)}`, true);
  }
}

const MODES: [Mode, string, string][] = [
  ["light", "Light", "sun"],
  ["dark", "Dark", "moon"],
  ["eyesafe", "Eye safe", "eye"],
  ["auto", "Auto: follows your device", "auto"],
];

/** Light / Dark / Eye safe / Auto, as in the prototypes' header. */
export function ModePicker({ mode, labels = false }: { mode: Mode; labels?: boolean }) {
  return (
    <div className="seg modepick" role="group" aria-label="Appearance">
      {MODES.map(([m, title, icon]) => (
        <button key={m} type="button" title={title} aria-label={title} aria-pressed={mode === m} onClick={() => saveSettings({ mode: m })}>
          <Icon name={icon} />
          {labels && <span>{m === "auto" ? "Auto" : title}</span>}
        </button>
      ))}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><b>{title}</b>{children}</div>;
}

/** The end of a long list that grows as someone scrolls, so thousands of rows open as fast as ten. It adds the next ones
 *  when it comes near the screen; the button is for the keyboard, and for browsers that can't tell. The list is what stands
 *  just before it. `onMore(true)` means all the rest, at once: paper can't be scrolled. */
export function ShowMore({ left, onMore }: { left: number; onMore(all?: boolean): void }) {
  const button = useRef<HTMLButtonElement>(null), more = useRef(onMore);
  more.current = onMore;
  useEffect(() => {
    const all = () => flushSync(() => more.current(true));
    window.addEventListener("beforeprint", all);
    return () => window.removeEventListener("beforeprint", all);
  }, []);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    // Not while the button has the focus: rows would pour in above it and carry it (and the person's place) away.
    const o = new IntersectionObserver((es) => { if (document.activeElement !== button.current && es.some((e) => e.isIntersecting)) more.current(); }, { rootMargin: "900px" });
    o.observe(button.current!);
    return () => o.disconnect();
  }, [left]);
  /** After a press one goes on at the first new row. (The button moves far down, or is gone.) */
  const press = (e: MouseEvent) => {
    const last = button.current!.parentElement!.previousElementSibling?.lastElementChild;
    flushSync(() => more.current());
    // A finger or mouse press leaves the page where it is; Enter and Space count as no press.
    last?.nextElementSibling?.querySelector<HTMLElement>("a[href], input, button")?.focus({ preventScroll: e.detail > 0 });
  };
  return <p className="btns show-more"><button className="btn" type="button" ref={button} onClick={press}>Show more ({left.toLocaleString()})</button></p>;
}
