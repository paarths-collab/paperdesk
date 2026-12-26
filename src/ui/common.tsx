import { useEffect, useRef, type ReactNode } from "react";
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
 *  when it comes near the screen; the button is for the keyboard, and for browsers that can't tell. */
export function ShowMore({ left, onMore }: { left: number; onMore(): void }) {
  const button = useRef<HTMLButtonElement>(null), more = useRef(onMore);
  more.current = onMore;
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const o = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) more.current(); }, { rootMargin: "900px" });
    o.observe(button.current!);
    return () => o.disconnect();
  }, [left]);
  return <p className="btns show-more"><button className="btn" type="button" ref={button} onClick={onMore}>Show more ({left.toLocaleString()})</button></p>;
}
