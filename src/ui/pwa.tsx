import { useState, useSyncExternalStore } from "react";
import { Icon } from "./icons";
import { prefs, KEYS } from "./prefs";

// ── Service worker: register (production only, from main.tsx) and offer updates ──
let waiting: ServiceWorker | null = null;
let wantReload = false;
const subs = new Set<() => void>();
const notify = () => subs.forEach((f) => f());

export function registerServiceWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const sw = navigator.serviceWorker;
  const start = async () => {
    try {
      const reg = await sw.register("/sw.js");
      // A new version is waiting only if a page was already controlled (not on the very first install).
      const offer = async (w: ServiceWorker | null) => {
        // Asking takes a moment: only one that still waits after it is offered.
        if (w && sw.controller && !(await isThisPage(w)) && w.state === "installed") { waiting = w; notify(); }
      };
      const watch = (w: ServiceWorker | null) => w?.addEventListener("statechange", () => {
        if (w.state === "installed") offer(w);
        // A still newer one took its place before anybody asked for it.
        else if (w.state === "redundant" && waiting === w) { waiting = null; notify(); }
      });
      offer(reg.waiting);
      watch(reg.waiting);
      watch(reg.installing); // found before we could listen
      reg.addEventListener("updatefound", () => watch(reg.installing));
      // Check for a new version when the app comes back to the front.
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
    } catch { /* no offline support then; the app still works */ }
  };
  if (document.readyState === "complete") start();
  else window.addEventListener("load", start, { once: true });
  sw.addEventListener("controllerchange", () => {
    if (!wantReload) return;
    wantReload = false;
    location.reload();
  });
}

/** Whether this page is the version that waits: opened with a connection, a page comes fresh, before its worker does.
 *  Then there is nothing to offer, and the worker takes over by itself. (An older worker doesn't answer: "no".) */
function isThisPage(w: ServiceWorker): Promise<boolean> {
  const files = [...document.querySelectorAll("script[src], link[href]")].map((e) => e.getAttribute("src") ?? e.getAttribute("href")!).filter((x) => /^\/assets\/.+\.(js|css)$/.test(x));
  if (!files.length) return Promise.resolve(false);
  return new Promise((answer) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e) => { answer(e.data === true); port1.close(); };
    setTimeout(() => { answer(false); port1.close(); }, 2000);
    w.postMessage({ type: "IS_THIS_YOU", files }, [port2]);
  });
}

/** The new service worker takes over only when the person asks (it waits for this message). */
export function applyUpdate() {
  // Another window may have let it take over already: then no change of worker follows, and reloading is all it takes.
  if (waiting?.state !== "installed") return location.reload();
  wantReload = true;
  waiting.postMessage({ type: "SKIP_WAITING" });
  // The new one can't take over while the old one has a request open, and Chrome can miss the moment when it is free.
  // Loading the page again settles that, so the button is never without an answer.
  setTimeout(() => location.reload(), 10_000);
}

/** `quiet`: someone is reading. The message would lie over a bar or a sheet, so it waits until they leave. */
export function UpdateToast({ quiet }: { quiet?: boolean }) {
  const ready = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => !!waiting, () => false);
  const [hidden, setHidden] = useState(false);
  if (!ready || hidden || quiet) return null;
  return (
    <div className="update" role="status">
      <span>Update available</span>
      <button className="btn primary sm" type="button" onClick={applyUpdate}>Reload</button>
      <button className="btn ghost sm" type="button" aria-label="Not now" onClick={() => setHidden(true)}><Icon name="x" /></button>
    </div>
  );
}

// ── "Add to Home Screen" hint for iPhone and iPad Safari: on Home, once the setup questions are answered or skipped ──
export function isIosSafari(nav: Pick<Navigator, "userAgent" | "maxTouchPoints"> & { platform?: string } = navigator): boolean {
  const ua = nav.userAgent || "";
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav.maxTouchPoints || 0) > 1);
  const otherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua);
  return ios && /Safari/.test(ua) && !otherBrowser;
}

export function isStandalone(): boolean {
  try {
    return (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia("(display-mode: standalone)").matches;
  } catch {
    return false;
  }
}

/** `saved`: there is something here already. The app on the Home Screen has a storage of its own, so it starts without it. */
export function InstallHint({ saved }: { saved?: boolean }) {
  const [show, setShow] = useState(() => isIosSafari() && !isStandalone() && !prefs.get(KEYS.installHint));
  if (!show) return null;
  return (
    <div className="card install" role="note">
      <Icon name="share" />
      <p><b>Install Paperdesk.</b> Tap the Share button, then <b>Add to Home Screen</b>, to open Paperdesk like an app, full screen.{saved && " The app on your Home Screen begins with a library of its own, so turn on Sync or take a backup along first."}</p>
      <button className="btn ghost sm" type="button" aria-label="Dismiss" onClick={() => { prefs.set(KEYS.installHint, "1"); setShow(false); }}><Icon name="x" /></button>
    </div>
  );
}
