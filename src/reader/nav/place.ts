// Which section someone is in, and going to another one: used by the contents, bookmarks and "next section".
import { firstWhere } from "../../lib/values";
import type { KitApi } from "../kit";
import type { Reader } from "../reader";
import { unitsOf } from "../units";
import { indexAt, outlineOf, type Entry } from "./outline";

type Eyes = Pick<Reader, "api" | "attention">;

/** A heading this far down the window, or higher, has begun: someone is reading the lines below it. (Going to one puts it at 88, which has to count on a low window too.) */
const topLine = (height: number) => Math.max(112, height * 0.3);
/** The reader's own bar covers this much at the top. */
const BAR = 56;
/** About five lines: further into a section than this, "previous" means its start. */
const INTO = 400;
/** Someone who goes on again this soon was only passing by: the way back leads to where they were reading before. */
const PASSING_MS = 10_000;
const GLIDE_MS = 1200;

/** How far down the window the line is that decides the current section. On the last screen it moves down to the bottom, because the last headings can't be scrolled up to the top any more. */
export function sectionLine(scrollY: number, height: number, tall: number): number {
  const most = Math.max(0, tall - height), room = Math.min(height, most);
  const near = room ? Math.min(1, Math.max(0, scrollY - (most - room)) / room) : 0, top = topLine(height);
  return top + (height - top) * near;
}

/** The place gone to last. It counts as where someone is until the page is moved away from there: the page may still be gliding to it, and a last heading may never reach the top. */
interface Gone { to: number; when: number; y: number }
const gone = new WeakMap<KitApi, Gone>();
const gliding = (g: Gone) => Date.now() - g.when < GLIDE_MS;
function lastGone(api: KitApi): Gone | null {
  const g = gone.get(api);
  return g && (gliding(g) || Math.abs(window.scrollY - g.y) < 4) ? g : null;
}
function noteGone(api: KitApi, to: number): void {
  if (!gone.has(api)) api.on("move", () => { const g = gone.get(api); if (g && gliding(g)) g.y = window.scrollY; });
  gone.set(api, { to, when: Date.now(), y: window.scrollY });
}

/** The place under the section line, worked out from the headings around it. -1: the first heading is still below the window. */
function atLine(api: KitApi, entries: Entry[]): number {
  const box = api.root.getBoundingClientRect();
  if (!box.height || !entries.length) return 0;
  const y = window.scrollY + sectionLine(window.scrollY, window.innerHeight, document.documentElement.scrollHeight);
  const top = (e: Entry) => (e.el && api.yOf(e.start)) ?? box.top + window.scrollY;
  const i = firstWhere(0, entries.length, (k) => top(entries[k]) > y) - 1;
  if (i < 0) return top(entries[0]) < window.scrollY + window.innerHeight ? entries[0].start : -1;
  const e = entries[i], next = entries[i + 1], from = top(e), to = next ? top(next) : window.scrollY + box.bottom, end = next?.start ?? api.text().length;
  return Math.max(e.start, Math.min(end - 1, Math.round(e.start + (end - e.start) * ((y - from) / Math.max(1, to - from)))));
}

/** Where someone is, as a text offset: what is being heard, else what they have just gone to, else the guide's place, else the line near the top of the window. `into`: far enough into its section that "previous" means its start. */
interface Now { at: number; into: boolean }
function whereNow({ api, attention }: Eyes, entries: Entry[]): Now {
  if (!api) return { at: 0, into: false };
  const exact = attention?.exact() ?? null, last = lastGone(api);
  const known = last && !(exact !== null && api.narrator.state().playing) ? last.to : exact;
  const at = known ?? atLine(api, entries), start = entries[indexAt(entries, at)]?.start ?? 0;
  if (known !== null) return { at, into: at - start > INTO };
  // By eye: its heading has left the window at the top.
  const y = api.yOf(start);
  return { at, into: at > start && y !== null && y - window.scrollY < BAR };
}
export const placeNow = (r: Eyes): number => (r.api ? whereNow(r, outlineOf(r.api)).at : 0);

/** The heading to go to for "next section" (1) or "previous section" (-1), or null at either end. */
export function sectionFrom(entries: Entry[], { at, into }: Now, by: 1 | -1): Entry | null {
  const i = at < (entries[0]?.start ?? 0) ? -1 : indexAt(entries, at);
  return (by < 0 && into ? entries[i] : entries[i + by]) ?? null;
}

/** Goes to the next or previous heading. Returns where that is, or null when there is none in that direction. */
export function stepSection(r: Eyes, by: 1 | -1): Entry | null {
  if (!r.api) return null;
  const entries = outlineOf(r.api), to = sectionFrom(entries, whereNow(r, entries), by);
  if (to) goToSection(r, to);
  return to;
}

/** Has the person asked for less movement on the screen? */
export const calm = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** The place someone went to a moment ago and hasn't left since, or null. */
export function justGoneTo(api: KitApi): number | null {
  const last = lastGone(api);
  return last && Date.now() - last.when < PASSING_MS ? last.to : null;
}

/** Before going somewhere: remembers the place being read, however near, unless someone is only passing through one place on the way to the next. */
export function setOff(api: KitApi): void {
  if (justGoneTo(api) === null) api.leave();
}

/** After going to a place: the voice, the keyboard and screen readers come along. */
export function arrived(api: KitApi, to: number, el?: Element | null): void {
  noteGone(api, to);
  if (api.narrator.state().playing) api.narrator.playAt(to);
  land(el ?? unitsOf(api).blockAt(to)?.el);
}

/** Goes to a section, with a way back to where someone was reading. */
export function goToSection({ api }: Eyes, entry: Entry): void {
  if (!api) return;
  setOff(api);
  if (entry.el) api.goTo(entry.start, { remember: false });
  // The beginning is the very top, with the title.
  else window.scrollTo({ top: 0, behavior: calm() || window.scrollY > window.innerHeight * 3 ? "auto" : "smooth" });
  arrived(api, entry.start, entry.el);
}

/** Gives the focus to a heading or paragraph for as long as someone stays there, so Tab and screen readers go on from it. (Only an attribute, and only meanwhile: the text itself isn't touched.) */
export function land(el: Element | null | undefined): void {
  if (!(el instanceof HTMLElement)) return;
  // After a sheet has closed and given the focus back.
  setTimeout(() => {
    if (!el.isConnected) return;
    el.tabIndex = -1;
    el.addEventListener("blur", () => el.removeAttribute("tabindex"), { once: true });
    el.focus({ preventScroll: true });
  }, 60);
}
