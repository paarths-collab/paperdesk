// Reading aloud with the browser's own voices: free, on this device, and offline when the voice is installed.
// Marks the paragraph (class kit-reading) and the word (::highlight(kit-word)) being read. Used by kit.js,
// which gives it timers that end with the reader.
import { sentenceEnds } from "../lib/sentences";
import type { Place } from "../lib/search";
import type { NarrationState, Narrator } from "./kit";

// What's read: paragraphs, h2–h4 headings, list items and quotes, each piece of text once. When one
// holds others (li > p, blockquote > p) the inner ones are read, unless the outer one also has words
// of its own beside them (a list item with a sub-list): then it's read whole and the inner ones are
// skipped. A quote's <cite> line isn't read. Pull quotes, tables and figures are skipped.
const READ = "p, h2, h3, h4, li, blockquote";
export function readingBlocks(root: Element): Element[] {
  const doc = root.ownerDocument;
  const own = (b: Element) => {
    const w = doc.createTreeWalker(b, NodeFilter.SHOW_TEXT);
    for (let t: Node | null; (t = w.nextNode());) if (/\S/.test((t as Text).data) && t.parentElement!.closest(READ + ", cite") === b) return true;
    return false;
  };
  const out: Element[] = [];
  (function walk(node: Element) {
    for (const b of node.children) {
      if (b.matches(".pullquote, table, figure")) continue;
      if (!b.matches(READ)) walk(b);
      else if (!b.textContent!.trim()) continue;
      else if (b.querySelector(READ) && !own(b)) walk(b);
      else out.push(b);
    }
  })(root);
  return out;
}

// A block's text in pieces of a sentence or a few (about 200 characters at most) for the speech
// engine: long utterances can stop partway. Each piece is [start, end) in the block's text, so word
// positions map straight back to it. An over-long sentence is cut at a comma, semicolon, colon or
// dash, else at a space.
const PIECE = 200;
export function pieces(text: string, lang?: string): Place[] {
  const ends = sentenceEnds(text, lang);
  const out: Place[] = [];
  const add = (a: number, b: number) => { while (a < b && /\s/.test(text[a])) a++; if (/\S/.test(text.slice(a, b))) out.push([a, b]); };
  const cut = (a: number) => {
    const w = text.slice(a, a + PIECE);
    let k = Math.max(w.lastIndexOf(", "), w.lastIndexOf("; "), w.lastIndexOf(": "), w.lastIndexOf(" — "), w.lastIndexOf(" – "));
    if (k < PIECE / 3) k = w.lastIndexOf(" ");
    return k > 0 ? a + k + 1 : a + PIECE;
  };
  let s = 0, last = 0; // the piece being built starts at s; last = the end of its last whole sentence
  for (const e of ends) {
    if (e - s > PIECE && last > s) { add(s, last); s = last; }
    while (e - s > PIECE) { const c = cut(s); add(s, c); s = c; }
    last = e;
  }
  if (last > s) add(s, last);
  return out.length ? out : [[0, text.length]];
}

const wordCount = (s: string) => (s.trim().match(/\S+/g) || []).length;
/** Silent read-along pace, when there is no voice. */
const SIM_WPM = 190;
/** Spoken words a minute at normal speed. */
const SPOKEN_WPM = 165;
export const VOICE_RATES = [0.8, 1, 1.25, 1.5, 2];

// macOS novelty voices (Albert, Bad News, …) come after every other voice on the device.
const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|pipe organ|superstar|trinoids|whisper|wobble|zarvox)\b/i;

/**
 * The voices for a language, best first. Voices on this device come first: network voices (such as Chrome's
 * "Google US English") often send no word positions, so the word highlight stops, and long text can cut off.
 * Then the better-sounding ones, your region's, the system default.
 */
export function voicesFor(all: SpeechSynthesisVoice[], lang: string, region = ""): SpeechSynthesisVoice[] {
  const want = lang.toLowerCase(), base = want.split("-")[0];
  const near = want.includes("-") ? want : region.toLowerCase();
  const tag = (v: SpeechSynthesisVoice) => String(v.lang || "").replace(/_/g, "-").toLowerCase();
  const score = (v: SpeechSynthesisVoice) => (v.localService ? 0 : 100) + (NOVELTY.test(v.name) ? 50 : 0) + (/natural|premium|enhanced|neural/i.test(v.name) ? 0 : 8)
    + (tag(v) === near ? 0 : 4) + (v.default ? 0 : 2) + (/samantha|daniel|karen|moira|serena/i.test(v.name) ? 0 : 1);
  return all.filter((v) => tag(v).split("-")[0] === base).sort((a, b) => score(a) - score(b));
}

/** What the narrator needs from the reader. */
export interface NarratorHost {
  root: HTMLElement;
  win: Window & typeof globalThis;
  hasHighlights: boolean;
  offsetOf(node: Node, offset: number): number;
  rangeAt(start: number, end: number): Range | null;
  /** The place on the reading line now: where listening starts. */
  here(): number;
  toast(msg: string): void;
  later(fn: () => void, ms: number): unknown;
  cancel(timer: unknown): void;
  /** Bring a paragraph into view when it isn't. */
  show(block: Element): void;
  onState(s: NarrationState): void;
  /** The word being read, as text offsets (null when none is). */
  onWord(place: Place | null): void;
}

export function makeNarrator(host: NarratorHost): Narrator {
  const { root, win, later, cancel, toast } = host;
  const synth = win.speechSynthesis;
  let list: Element[] | null = null, wordsFrom: number[] | null = null;
  // Listed when they are first needed: a long book has thousands.
  const blocks = () => (list ??= readingBlocks(root));
  let i = 0, piece = 0, playing = false, started = false, rate = 1, voiceName = "", token = 0, timer: unknown = null, word: Place | null = null;
  let live: SpeechSynthesisUtterance | null = null;
  let mode: NarrationState["mode"] = synth && typeof SpeechSynthesisUtterance !== "undefined" ? "speech" : "sim";

  // The article's language (the page's lang attribute, or an article's own), e.g. "en".
  const lang = () => root.closest<HTMLElement>("[lang]")?.lang || win.navigator.language || "en";
  const voices = () => (synth ? voicesFor(synth.getVoices(), lang(), String(win.navigator.language || "")) : []);
  const voice = () => { const all = voices(); return all.find((v) => v.name === voiceName) || all[0] || null; };
  const minutesLeft = () => {
    // Words from each block to the end, counted once.
    if (!wordsFrom) { wordsFrom = [0]; const b = blocks(); for (let k = b.length - 1; k >= 0; k--) wordsFrom.unshift(wordsFrom[0] + wordCount(b[k].textContent || "")); }
    return Math.max(1, Math.round((wordsFrom[Math.min(i, wordsFrom.length - 1)] || 0) / (SPOKEN_WPM * rate)));
  };
  const state = (): NarrationState => ({ playing, active: started, index: i, total: blocks().length, minutesLeft: minutesLeft(), rate, mode });
  const emit = () => host.onState(state());
  let marked: Element | null = null;
  const mark = () => {
    const now = started ? blocks()[i] ?? null : null;
    if (marked && marked !== now) marked.classList.remove("kit-reading");
    (marked = now)?.classList.add("kit-reading");
  };
  const clearWord = () => { if (host.hasHighlights) CSS.highlights.delete("kit-word"); if (word) { word = null; host.onWord(null); } };
  const showWord = (b: Element, at: number, len: number) => {
    const base = host.offsetOf(b, 0);
    word = [base + at, base + at + len];
    if (host.hasHighlights) { const r = host.rangeAt(word[0], word[1]); if (r) CSS.highlights.set("kit-word", new Highlight(r)); }
    host.onWord(word);
  };
  const cutUp = (k: number) => pieces(blocks()[k].textContent || "", lang());

  // Reads block i from its piece number `piece`, so pausing and playing again carries on from the same sentence.
  function speakCurrent() {
    const my = ++token, all = blocks();
    cancel(timer);
    clearWord();
    if (synth) synth.cancel();
    if (i >= all.length) { playing = false; started = false; i = 0; piece = 0; mark(); emit(); toast("Finished listening"); return; }
    mark(); host.show(all[i]); emit();
    const b = all[i], text = b.textContent || "", ps = cutUp(i);
    if (piece >= ps.length) piece = 0;
    const nextBlock = () => { piece = 0; i++; speakCurrent(); };
    if (mode === "speech") {
      const v = voice();
      let began = false;
      // One piece per utterance; the next starts when it ends. Word positions count from the piece's start.
      const say = () => {
        const [s, e] = ps[piece], u = new SpeechSynthesisUtterance(text.slice(s, e));
        live = u; // held on to: some browsers drop an utterance nothing refers to, and its end event with it
        if (v) u.voice = v; else u.lang = lang();
        u.rate = rate;
        u.onstart = () => { began = true; };
        u.onboundary = (ev) => {
          if (my !== token || (ev.name && ev.name !== "word")) return;
          const at = s + ev.charIndex;
          showWord(b, at, ev.charLength || ((text.slice(at, e).match(/^\S+/) || [""])[0].length));
        };
        u.onend = () => { if (my !== token || !playing) return; if (++piece < ps.length) say(); else nextBlock(); };
        u.onerror = (ev) => {
          if (my !== token || ev.error === "interrupted" || ev.error === "canceled") return;
          // Browsers only let a page speak after a tap or a key press on it.
          if (ev.error === "not-allowed") { n.pause(); toast("Press Listen to start reading aloud"); return; }
          mode = "sim"; speakCurrent();
        };
        synth.speak(u);
      };
      say();
      // No voice started (common in embedded browsers): fall back to a silent read-along.
      timer = later(() => { if (my === token && playing && !began) { mode = "sim"; speakCurrent(); } }, 2500);
    } else {
      const ws = [...text.matchAll(/\S+/g)].filter((m) => m.index >= ps[piece][0]);
      const per = 60000 / (SIM_WPM * rate);
      let w = 0;
      (function step() {
        if (my !== token) return;
        if (w < ws.length) {
          const m = ws[w++];
          while (piece < ps.length - 1 && m.index >= ps[piece][1]) piece++;
          showWord(b, m.index, m[0].length);
          timer = later(step, per);
        } else if (playing) nextBlock();
      })();
    }
  }
  const go = (k: number, p = 0) => { i = k; piece = p; };
  const again = () => { if (playing) speakCurrent(); else { mark(); emit(); } };
  /** Moves to the sentence holding a text offset (or the first one after it). */
  const goAt = (offset: number) => {
    const b = blocks();
    let k = b.findIndex((x) => host.offsetOf(x, 0) + (x.textContent || "").length > offset);
    if (k < 0) k = b.length - 1;
    const at = offset - host.offsetOf(b[k], 0);
    go(k, at <= 0 ? 0 : Math.max(0, cutUp(k).findIndex(([, e]) => at < e)));
  };
  const n: Narrator = {
    get blocks() { return blocks(); },
    // The first time, it starts from the line being read, not from the top.
    play() { if (!blocks().length) return; if (!started) goAt(host.here()); playing = true; started = true; speakCurrent(); },
    pause() { playing = false; token++; cancel(timer); if (synth) synth.cancel(); emit(); },
    toggle() { if (playing) n.pause(); else n.play(); },
    stop() { n.pause(); started = false; go(0); clearWord(); mark(); emit(); },
    next() { go(Math.min(blocks().length - 1, i + 1)); again(); },
    prev() { go(Math.max(0, i - 1)); again(); },
    skip(by) {
      if (!blocks().length) return;
      if (by > 0) { if (piece + 1 < cutUp(i).length) piece++; else if (i + 1 < blocks().length) go(i + 1); }
      else if (piece > 0) piece--;
      else if (i > 0) go(i - 1, cutUp(i - 1).length - 1);
      again();
    },
    playFrom(k) { go(Math.max(0, Math.min(blocks().length - 1, k))); started = true; n.play(); },
    playAt(offset) { if (!blocks().length) return; goAt(offset); started = true; n.play(); },
    at() {
      if (!started || !blocks()[i]) return null;
      if (word) return word;
      const base = host.offsetOf(blocks()[i], 0), p = cutUp(i)[piece];
      return p ? [base + p[0], base + p[1]] : null;
    },
    setRate(r) { if (r === rate) return; rate = r; if (playing) speakCurrent(); else emit(); },
    cycleRate() { n.setRate(VOICE_RATES[(VOICE_RATES.indexOf(rate) + 1) % VOICE_RATES.length]); },
    setVoice(name) { if (name === voiceName) return; voiceName = name; if (playing) speakCurrent(); },
    voices: () => voices().map((v) => ({ name: v.name, lang: v.lang, local: v.localService })),
    // The block holding a node (blocks never overlap), else the first block after it.
    indexAt(node) {
      const b = blocks(), k = b.findIndex((x) => x.contains(node));
      if (k >= 0) return k;
      const next = b.findIndex((x) => node.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
      return next >= 0 ? next : Math.max(0, b.length - 1);
    },
    state,
    // Silences and forgets everything (the engine is going away). Speaks nothing.
    destroy() {
      const wasOn = playing || started;
      playing = false; started = false; token++; cancel(timer); live = null;
      if (synth && wasOn) synth.cancel();
      if (synth && setVoices) synth.onvoiceschanged = null;
      marked?.classList.remove("kit-reading");
      if (host.hasHighlights) CSS.highlights.delete("kit-word");
    },
  };
  void live;
  // Asking for the voices once makes some browsers start loading them.
  let setVoices = false;
  if (synth && synth.getVoices().length === 0 && "onvoiceschanged" in synth && !synth.onvoiceschanged) { synth.onvoiceschanged = () => {}; setVoices = true; }
  return n;
}
