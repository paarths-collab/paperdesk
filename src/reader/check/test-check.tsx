// What the tests of the check share: a text with enough in it to ask about, and the steps someone takes through it.
// Not a test file itself.
import type { ReactNode } from "react";
import { expect, vi } from "vitest";
import { listCards } from "../../lib/study";
import type { Card, Highlight } from "../../lib/types";
import type { KitApi } from "../kit";
import { useReaderEvent, type ReaderEvents } from "../reader";
import { showPart, typeInto, type ShowOptions, type Shown } from "../test-reader";

export const TEXT = `
<p>Everyone loses the thread now and then, and nobody likes to say so. You reach the bottom of a page and realise that nothing on it has stayed with you. The words went past your eyes while your mind was somewhere else. Researchers who study reading call the experience mind wandering, and they find it in roughly a third of the time.</p>
<h2>What attention does</h2>
<p>Attention works like a spotlight. It makes a small area bright, but it leaves the rest of the room in the dark. When the light moves away from the page, reading carries on, but understanding stops.</p>
<p>Working memory is the other half of the story. It holds only a few ideas at once, perhaps four, and a long sentence with several clauses can fill it before the sentence is finished.</p>
<h2>What helps</h2>
<p>Testing yourself is the strongest of these habits. People who close the book and try to remember do better a week later than people who read the same page twice. Psychologists call this the testing effect.</p>
<p>Spacing helps as well. A review after one day, another after three days, and another after a week will hold an idea for months. The gaps do the work, because each time you have to reach a little further for the answer.</p>
<h2>The secret</h2>
<p>The secret at the end is patience. Nobody should be asked about patience before they get here.</p>`;

/** What the AI might say about “What helps”: two good questions to choose from, an open one, and four that must not be asked. */
export const QUIZ = {
  questions: [
    { question: "What makes remembering stronger?", options: ["Reading a page twice", "Closing the book and trying to remember", "Reading more slowly"], right: 1, answer: "Trying to remember, because it is harder.", quote: "People who close the book and try to remember do better a week later" },
    { question: "What do psychologists call it?", options: ["The spotlight", "The testing effect", "Mind wandering"], right: 1, answer: "The testing effect.", quote: "Psychologists call this the testing effect" },
    { question: "Why do the gaps help?", options: [], right: 0, answer: "You have to reach further for the answer.", quote: "each time you have to reach a little further for the answer" },
    { question: "Who made this up?", options: ["One", "Two"], right: 0, answer: "Nobody.", quote: "These words are nowhere in the text at all" },
    { question: "What is the secret?", options: ["Patience", "Speed"], right: 0, answer: "Patience.", quote: "The secret at the end is patience" },
    { question: "Which one is it?", options: ["The same", "The same"], right: 0, answer: "Neither.", quote: "Psychologists call this the testing effect" },
    { question: "Which is right?", options: ["One", "Two"], right: 4, answer: "None.", quote: "Psychologists call this the testing effect" },
  ],
};
export const DIGEST = {
  summary: "Two habits help you to remember.", terms: [],
  points: [
    { text: "Trying to remember works better than reading twice.", quote: "do better a week later than people who read the same page twice" },
    { text: "Time between two sittings helps.", quote: "each time you have to reach a little further for the answer" },
    { text: "Nothing in the text says this.", quote: "These words are nowhere in the text at all" },
  ],
};

export const mark = (id: string, text: string): Highlight => ({ id, docId: "", color: "yellow", note: "", start: 0, end: 0, text, prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false });

// ── Time ── (two presses in one moment count as one, so every press comes a second later)
let clock = 0;
export function startClock(): void { clock = Date.now(); vi.spyOn(Date, "now").mockImplementation(() => clock); }
export const later = (ms: number): void => { clock += ms; };

// ── One item, and what is on the screen ──
export let s: Shown;
export let answered: ReaderEvents["answered"][] = [];
let n = 0;
function Ears() { useReaderEvent("answered", (a) => { answered.push(a); }); return null; }

/** Shows a part in an item of its own, with the eyes on these words. */
export async function show(part: ReactNode, { at = "The gaps do the work", ...o }: ShowOptions & { at?: string | null } = {}): Promise<Shown> {
  answered = [];
  s = await showPart(<><Ears />{part}</>, { html: TEXT, ...o, doc: { id: `check-${n++}`, ...o.doc } });
  if (at) { const place = s.api.text().indexOf(at); if (place < 0) throw new Error(`Not in the text: ${at}`); s.r.attention!.follow(() => place); }
  return s;
}
export const press = async (name: string | RegExp): Promise<void> => { later(1000); await s.press(name); };
/** A key, where the focus is now. */
export const key = async (k: string, more: KeyboardEventInit = {}): Promise<void> => {
  later(1000);
  await s.act(() => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...more })));
};
/** At the first lines, whenever the engine measures again: a page without a layout counts as read to its end. */
export const atTheTop = (api: Pick<KitApi, "progress">): void => { Object.defineProperty(api, "progress", { get: () => 0, set: () => {}, configurable: true }); };
/** Lets the item be read aloud (without a voice). Says whether it is being read now. */
export function readAloud(): () => boolean {
  const { narrator } = s.api, now = narrator.state();
  let playing = true;
  vi.spyOn(narrator, "state").mockImplementation(() => ({ ...now, playing, active: true }));
  vi.spyOn(narrator, "pause").mockImplementation(() => { playing = false; });
  vi.spyOn(narrator, "play").mockImplementation(() => { playing = true; });
  return () => playing;
}
export const type = (css: string, words: string): Promise<void> => s.act(() => typeInto(document.querySelector(css), words));

export const box = (): HTMLElement | null => document.querySelector<HTMLElement>(".ck");
export const words = (css: string): string => (document.querySelector<HTMLElement>(css)?.textContent ?? "").replace(/\s+/g, " ").trim();
export const title = (): string => words(".ck h2");
export const about = (): string => words(".ck-about b") || (document.querySelector<HTMLSelectElement>(".ck-about select")?.selectedOptions[0]?.textContent ?? words(".ck-about"));
export const buttons = (): string[] => [...document.querySelectorAll<HTMLElement>(".ck-page button, .ck-quick button")].map((b) => (b.getAttribute("aria-label") || b.textContent || "").trim());
export const cards = (): Promise<Card[]> => listCards(s.r.doc.id);
/** Looks again until it is so: things come out of the database first. */
export async function seen(look: () => void): Promise<void> {
  for (let i = 0; ; i++) {
    try { look(); return; } catch (e) { if (i > 40) throw e; }
    await s.act(() => {});
  }
}
/** The words that are missing in the sentence on the screen, found in the text. */
export function hidden(): string {
  const parts = [...document.querySelector(".pc-ask")!.childNodes].map((x) => (x instanceof HTMLInputElement ? "\0" : x.textContent)).join("").split("\0"), text = s.api.text().replace(/\s+/g, " ");
  expect(parts).toHaveLength(2);
  for (let i = text.indexOf(parts[0]); i >= 0; i = text.indexOf(parts[0], i + 1)) {
    const from = i + parts[0].length, to = text.indexOf(parts[1], from);
    if (to > from && to - from < 60) return text.slice(from, to);
  }
  throw new Error(`Not a sentence of the text: ${parts.join("___")}`);
}
