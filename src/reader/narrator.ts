// Reading aloud with the browser's own voices: free, on this device, and without a connection. It says one sentence
// at a time and marks it (::highlight(kit-said)), with the word (kit-word) and the paragraph (class kit-reading).
// What is said for each part of the text is worked out in listen/spoken.ts. Without a voice the words are only
// marked, at a steady pace. Used by kit.js, which gives it timers that end with the reader.
import { sentenceEnds, words } from "../lib/sentences";
import { firstWhere } from "../lib/values";
import type { Place } from "../lib/search";
import type { NarrationState, Narrator, PaidVoice } from "./kit";
import { guessLang, langHere } from "./listen/language";
import { aloud, folded, piecesOf, placeOf, stopsIn, wordAt, type Piece, type Stop } from "./listen/spoken";
import { voicesFor } from "./listen/voices";
export { voicesFor };

// What's read: paragraphs, h2–h6 headings, list items, terms and their meanings, and quotes, each piece of text once. When one
// holds others (li > p, blockquote > p) the inner ones are read, unless the outer one also has words
// of its own beside them (a list item with a sub-list): then it's read whole and the inner ones are
// skipped. A quote's <cite> line isn't read. Pull quotes, tables and figures are skipped.
const READ = "p, h2, h3, h4, h5, h6, li, blockquote, dt, dd";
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

/** Words a minute of the silent read-along, and of the browsers' voices at their normal speed. */
const SILENT_WPM = 190;
export const SPOKEN_WPM = 165;
/** A voice that hasn't begun by then isn't going to: one that isn't even listed, one on this device, one that comes over the network. */
const START_MS = { unknown: 1300, here: 2500, online: 7000 };
/** What is said right after a voice was cut off can get lost, so it gets a moment. */
const BREATH_MS = 60;
/** Browsers can list their voices late. */
const LISTED_MS = 700;
/** Longer sentences are said in parts (sooner at slow speeds): voices tend to stop when one thing takes too long. */
const LONGEST = 180, LONGEST_SLOW = 120;
/** From here on "back" first goes to the start of the sentence, like the button on any player. */
const UNDER_WAY_MS = 2500;
/** A voice that fell silent longer ago than this (the phone was locked) doesn't start again by itself. */
const LATE_MS = 90_000;
/** A new speed is heard once the slider rests. */
const REST_MS = 250;
const TRIES = 3;

/** How long some words may take at normal speed, rather more than they need. Figures and Chinese characters are whole words. */
const patience = (s: string) => 110 * (s.length + 3 * (s.match(/\d/g)?.length ?? 0) + 2.5 * (s.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g)?.length ?? 0));

/** What the narrator needs from the reader. */
export interface NarratorHost {
  root: HTMLElement;
  win: Window & typeof globalThis;
  hasHighlights: boolean;
  offsetOf(node: Node, offset: number): number;
  rangeAt(start: number, end: number): Range | null;
  /** The item's text, in which the offsets count, and how many words that is. */
  text(): string;
  words(): number;
  /** The place on the reading line now: where listening starts when nobody says where. */
  here(): number;
  toast(msg: string): void;
  later(fn: () => void, ms: number): unknown;
  cancel(timer: unknown): void;
  onState(s: NarrationState): void;
  /** The word being read, as text offsets (null when none is). */
  onWord(place: Place | null): void;
  /** How much longer this place is to take (1: as long as the speed says). */
  slow?(offset: number): number;
}

export function makeNarrator(host: NarratorHost): Narrator {
  const { root, win, later, cancel, toast } = host, doc = root.ownerDocument;
  const synth = win.speechSynthesis && win.SpeechSynthesisUtterance ? win.speechSynthesis : null;
  let playing = false, active = false, ended: NarrationState["ended"] = null, rate = 1;
  /** Changes whenever it starts, stops or moves: what was on its way before that is out of date. */
  let token = 0;

  // ── Where it is: a stop (a paragraph, a heading…), one of its pieces, and the word it has come to ──
  let list: Stop[] | null = null, i = 0, k = 0, word: Place | null = null, reached = 0, begunAt = 0;
  // Listed when they are first needed: a long book has thousands.
  const stops = () => (list ??= stopsIn(root, host.offsetOf));
  let cut: { i: number; max: number; lang: string; pieces: Piece[] } | null = null, max = LONGEST;
  /** A stop's pieces, and the language it is in. */
  const at = (n: number) => {
    if (cut?.i === n && cut.max === max) return cut;
    const s = stops()[n], want = langHere(s.el.textContent || "", ownLang(s.el) || lang());
    return (cut = { i: n, max, lang: want, pieces: piecesOf(s, want, max) });
  };
  const here = (): Piece | null => (active && stops()[i] ? at(i).pieces[k] ?? null : null);
  /** The next stop with something to hear, from n on. Footnotes are passed over, unless it is among them. */
  function find(n: number, by: 1 | -1, notes = false): number {
    for (; stops()[n]; n += by) if ((notes || aloud.notes || !stops()[n].note) && !folded(stops()[n].el) && at(n).pieces.length) return n;
    return -1;
  }
  /** Moves to the sentence that holds a place in the text, or the first one after it. */
  function seek(offset: number): boolean {
    max = rate < 1 ? LONGEST_SLOW : LONGEST;
    const all = stops(), n = firstWhere(0, all.length, (x) => all[x].end > offset);
    let s = find(n, 1, true), p = s === n ? at(s).pieces.findIndex((x) => x.sentence[1] > offset) : 0;
    if (p < 0) { s = find(n + 1, 1, true); p = 0; }
    if (s < 0) { s = find(all.length - 1, -1, true); p = 0; }
    if (s < 0) return false;
    i = s; k = p;
    return true;
  }

  // ── The voice ──
  let voiceName = "", byHand = false;
  /** A voice from elsewhere that was switched on (the paid one); `paidFailed`: it didn't answer, so the device's own go on. */
  let paid: PaidVoice | null = null, paidFailed = false;
  const elsewhere = () => (paidFailed ? null : paid);
  /** It has spoken here; it never did (then a press gives it one more chance); its voices were waited for. */
  let heard = false, mute = false, chance = true, listed = false;
  /** Voices that turned out not to work (until the connection comes back, or one is picked by hand again). */
  const useless = new Set<string>();
  /** The voices that have been heard here. */
  const worked = new Set<string>();
  /** The voices for each language, sorted once: the state is asked for many times a second. */
  const sorted = new Map<string, SpeechSynthesisVoice[]>();
  let count = 0;
  /** What names the language of an element: itself, or something around it. */
  const named = (el: Element) => el.closest<HTMLElement>('[lang]:not([lang=""])');
  /** The language the item itself gives for one of its parts, or for all of it. "": it doesn't tell. */
  const ownLang = (el: Element) => { const by = named(el); return by && root.contains(by) ? by.lang : ""; };
  let guess: string | null = null;
  /** The item's language ("en"): what it says, else what its words look like, else that of the app around it. */
  const lang = () => ownLang(root) || (guess ??= guessLang(host.text())) || named(root)?.lang || win.navigator.language || "en";
  const installed = () => synth?.getVoices() ?? [];
  function fitting(want: string): SpeechSynthesisVoice[] {
    const all = installed();
    if (all.length !== count) { count = all.length; sorted.clear(); }
    const list = sorted.get(want) ?? voicesFor(all, want, String(win.navigator.language || "")).filter((v) => !useless.has(v.name));
    sorted.set(want, list);
    return list;
  }
  /** The one that was picked, when it speaks this language (or was picked for this very text); else the best on this device.
   *  An online voice sends the words to the company that makes it, so it never speaks without having been picked. */
  function voiceFor(want: string): SpeechSynthesisVoice | null {
    const all = fitting(want);
    const picked = byHand && want === lang() && !useless.has(voiceName) ? installed().find((v) => v.name === voiceName) : null;
    return all.find((v) => v.name === voiceName) ?? picked ?? all.find((v) => v.localService) ?? null;
  }
  /** Why the words are only marked, or "" when they are spoken. (A browser that lists no voices at all may still have one.) */
  const silence = (want: string): NarrationState["silent"] =>
    elsewhere() ? "" : !synth || mute ? "voice" : !installed().length || voiceFor(want) ? "" : fitting(want).length ? "online" : "language";

  // ── When to stop: after a passage, some minutes or a section ──
  let until = Infinity, limit: { ms: number } | { offset: number } | null = null, spent = 0, since = 0;
  const clock = () => { if (playing) spent += Date.now() - since; since = Date.now(); };
  const timeUp = (p: Piece) => !!limit && ("ms" in limit ? p.first && spent >= limit.ms : p.place[0] >= limit.offset);

  function state(): NarrationState {
    const p = here(), letters = host.text().length, silent = silence(p ? at(i).lang : lang());
    const left = Math.max(0, Math.min(until, letters) - (p?.place[0] ?? 0)) / Math.max(1, letters);
    return {
      playing, active, index: i, sentence: p?.sentence ?? null, aside: until < Infinity, minutesLeft: Math.max(1, Math.round((host.words() * left) / ((silent ? SILENT_WPM : SPOKEN_WPM) * rate))),
      rate, mode: silent ? "sim" : "speech", silent, ended, stopsIn: !limit ? null : "ms" in limit ? Math.max(1, Math.ceil((limit.ms - spent) / 60_000)) : "section",
    };
  }
  const emit = () => host.onState(state());

  // ── What is marked ──
  let marks = { word: true, sentence: true }, marked: Element | null = null;
  function draw(name: string, place: Place | null, priority: number) {
    if (!host.hasHighlights) return;
    const r = place && host.rangeAt(place[0], place[1]);
    if (!r) { CSS.highlights.delete(name); return; }
    const h = new Highlight(r);
    h.priority = priority;
    CSS.highlights.set(name, h);
  }
  function mark() {
    const el = here() && (marks.word || marks.sentence) ? stops()[i].el : null;
    if (marked !== el) marked?.classList.remove("kit-reading");
    (marked = el)?.classList.add("kit-reading");
    draw("kit-said", marks.sentence ? here()?.sentence ?? null : null, 1);
    draw("kit-word", marks.word ? word : null, 2);
  }
  function tell(place: Place | null) {
    if (!place && !word) return;
    word = place;
    draw("kit-word", marks.word ? word : null, 2);
    host.onWord(place);
  }

  // ── Reading ──
  let timer: unknown = null, alarm: unknown = null, fresh: unknown = null, deadline = 0, failures = 0, empty = 0;
  /** The voice that is saying it. */
  let speaker: SpeechSynthesisVoice | null = null;
  let live: SpeechSynthesisUtterance | null = null; // held on to: some browsers drop an utterance nothing refers to, and its end with it
  /** What waits for someone to look at the page again, or for the voices. */
  let held: (() => void) | null = null;
  const goOn = () => { const go = held; held = null; if (go) { cancel(timer); go(); } };
  const halt = () => { token++; cancel(timer); cancel(alarm); cancel(fresh); deadline = 0; held = null; paid?.stop(); };

  /** Says the piece it is at (from one of its characters on), after a moment's quiet. */
  function begin(wait = 0, from = 0) {
    halt();
    const my = token, busy = !!synth && !!live && (synth.speaking || synth.pending);
    if (busy) synth!.cancel();
    if (synth?.paused) synth.resume();
    live = null; reached = from; begunAt = Date.now();
    if (!from) tell(null);
    mark();
    emit();
    // Hearing of it, another part of the reader may have paused it or gone somewhere else.
    if (my !== token) return;
    const go = () => { if (my === token) say(my, from); }, quiet = doc.visibilityState === "hidden" ? 0 : wait, pause = Math.max(quiet, busy ? BREATH_MS : 0);
    // Without a pause it speaks right away: phones only allow the first words during the tap itself.
    if (pause) timer = later(go, pause); else go();
  }

  /** The speed for a piece: slower where the text is hard, if that was asked for. */
  const paceAt = (p: Piece) => rate / (host.slow?.(p.sentence[0]) ?? 1);

  /** Says it in the voice from elsewhere. It tells no words, so the sentence is what is marked. */
  function sayElsewhere(my: number, voice: PaidVoice) {
    const p = here()!, ahead = at(i).pieces.slice(k + 1, k + 3).map((x) => x.say);
    voice.say(p.say, paceAt(p), ahead, {
      ended: () => { if (my === token) next(); },
      interrupted: () => { if (my === token) narrator.pause(); },
      failed: (why) => { if (my !== token) return; paidFailed = true; toast(why); begin(); },
    });
  }

  function say(my: number, from: number) {
    const p = here()!, want = at(i).lang, other = elsewhere();
    if (other) { sayElsewhere(my, other); return; }
    if (synth && !listed && !installed().length && "onvoiceschanged" in synth) { listed = true; held = () => say(my, from); timer = later(goOn, LISTED_MS); return; }
    if (silence(want)) { walk(my, p, from, want); return; }
    if (win.navigator.userActivation?.hasBeenActive === false) { refused(); return; }
    const u = new win.SpeechSynthesisUtterance(p.say.slice(from)), v = voiceFor(want), asked = Date.now();
    let started = false, signs = 0;
    speaker = v;
    const begun = () => { started = heard = true; if (v) worked.add(v.name); };
    /** From now on it may be silent for so long. */
    const expect = () => {
      // Once it says which word it is at, the next word is all there is to wait for.
      const rest = p.say.slice(reached), soon = signs > 1 ? rest.match(/^\S*\s*\S*/)![0] : rest;
      const ms = started ? 4000 + patience(soon) / rate : START_MS[!v ? "unknown" : v.localService ? "here" : "online"];
      deadline = Date.now() + ms;
      cancel(alarm);
      alarm = later(check, ms);
    };
    if (v) u.voice = v;
    u.lang = v?.lang?.replace("_", "-") || want;
    u.rate = paceAt(p);
    u.onstart = () => { if (my !== token) return; begun(); expect(); };
    u.onboundary = (e) => {
      if (my !== token || (e.name && e.name !== "word")) return;
      begun(); signs++; failures = 0;
      reached = from + e.charIndex;
      tell(wordAt(p, reached, e.charLength, want));
      if (my === token) expect();
    };
    u.onend = () => {
      if (my !== token) return;
      // One that says it is done before it can have begun, again and again, isn't speaking at all.
      empty = started || Date.now() - asked > 50 ? 0 : empty + 1;
      if (empty > 5) { empty = 0; if (online(v)) passOver(v!); else { mute = true; begin(); } return; }
      failures = 0;
      next();
    };
    u.onerror = (e) => { if (my === token) failed(e.error, v); };
    live = u;
    synth!.speak(u);
    if (my === token) expect();
  }

  /** Without a voice the words are marked one by one, so there is still something to follow. */
  function walk(my: number, p: Piece, from: number, want: string) {
    const ws = words(p.say, want).filter(([, b]) => b > from);
    let n = 0;
    const step = () => {
      if (my !== token) return;
      if (doc.visibilityState === "hidden") { held = step; return; } // nobody is looking
      if (n === ws.length) { next(); return; }
      const [a, b] = ws[n++];
      reached = a;
      tell(placeOf(p, a, b));
      // A steady pace, with more time for a long word than for a short one.
      if (my === token) timer = later(step, (60_000 / (SILENT_WPM * rate)) * (host.slow?.(p.sentence[0]) ?? 1) * Math.min(1.8, 0.6 + (b - a) / 13));
    };
    step();
  }

  function next() {
    clock();
    const last = stops()[i];
    if (k + 1 < at(i).pieces.length) k++;
    else {
      const n = find(i + 1, 1, last.note);
      // (A passage that was asked for and ends with the text is still a passage: that isn't having read it all.)
      if (n < 0) { finish(until < Infinity ? "passage" : "text"); return; }
      i = n; k = 0;
    }
    const p = here()!;
    if (p.place[0] >= until) finish("passage");
    else if (timeUp(p)) finish("limit");
    else begin(quietBefore(last, stops()[i], p));
  }
  /** How long it is quiet before something, so a listener hears where a paragraph, a list or a chapter begins. */
  function quietBefore(last: Stop, stop: Stop, p: Piece): number {
    const between = last === stop ? (p.first ? Math.max(0, 1 / rate - 1) * 400 + (silence(at(i).lang) ? 250 : 0) : 0)
      : stop.rule ? 1000 : stop.kind === "heading" ? 700 : last.kind === "heading" ? 500 : stop.kind === "item" && last.kind === "item" ? 250 : 350;
    return last === stop ? between : between / Math.max(0.75, rate);
  }

  function finish(how: "text" | "passage" | "limit") {
    halt();
    playing = false; ended = how; until = Infinity;
    // After some minutes or a section it only pauses, at the sentence that would have come next.
    if (how === "limit") limit = null; else { active = false; i = k = 0; }
    tell(null); mark(); emit();
  }

  // ── Trouble ──
  const refused = () => { narrator.pause(); toast("Press Listen to start reading aloud"); };
  /** A voice that comes over the internet: whatever goes wrong with it says nothing about this browser. */
  const online = (v: SpeechSynthesisVoice | null) => v?.localService === false;
  /** Sets a voice aside and says the same with the best one that is left. */
  function passOver(v: SpeechSynthesisVoice) {
    useless.add(v.name); sorted.clear(); failures = 0;
    begin(0, reached);
  }
  function failed(why: string, v: SpeechSynthesisVoice | null) {
    // Browsers only let a page speak after a tap or a key press on it.
    if (why === "not-allowed") refused();
    // Something else on the page wants to be heard.
    else if (["interrupted", "canceled"].includes(why)) { if (synth!.speaking) narrator.pause(); else stuck(); }
    // It isn't there after all, or can't be reached: the next best one.
    else if (v && (online(v) || ["voice-unavailable", "language-unavailable", "network"].includes(why))) passOver(v);
    else stuck();
  }
  /** Voices fall silent without a word: after a pause, in a tab in the background, when a phone was locked. */
  function check() {
    const late = Date.now() - deadline;
    if (!playing || !deadline || late < -50) return; // (timers can be a little early)
    if (late > LATE_MS) narrator.pause(); else stuck();
  }
  function stuck() {
    // One over the internet that never spoke, that there is no connection for, or that has had its tries.
    if (online(speaker) && (!worked.has(speaker!.name) || win.navigator.onLine === false || failures >= TRIES)) { passOver(speaker!); return; }
    // No voice ever started (common in browsers inside other apps).
    if (!heard) { mute = true; begin(); return; }
    if (++failures > TRIES) { failures = 0; narrator.pause(); toast("The voice stopped. Press Listen to go on from here."); return; }
    // Once more from the word it was at. If that is what it stumbles over, on with the next sentence.
    if (failures < TRIES) begin(0, reached); else next();
  }
  const seen = () => { if (doc.visibilityState !== "hidden") { goOn(); check(); } };
  const changed = () => {
    // They came after all.
    if (mute && !heard && !count && installed().length) mute = false;
    sorted.clear();
    if (held) goOn(); else emit();
  };
  /** The connection is back: what couldn't be reached is worth another try. */
  const back = () => { useless.clear(); sorted.clear(); emit(); };
  win.addEventListener("online", back);
  doc.addEventListener("visibilitychange", seen);
  // (Not every browser tells when its voices are ready.)
  synth?.addEventListener?.("voiceschanged", changed);
  // Asking for them once makes some browsers start loading them.
  installed();

  // ── The buttons ──
  function start() {
    // (During the tap: a phone plays only what a tap has started.) Pressing Listen again gives it another try.
    paidFailed = false;
    paid?.prime();
    if (mute && chance && !playing && installed().length) { mute = false; chance = false; }
    clock();
    playing = active = true; ended = null; failures = empty = 0;
    begin();
  }
  /** Says it from there. While it is paused it only shows where that is, and whatever goes along with the words goes there too. */
  function again() {
    if (playing) { begin(); return; }
    const p = here()!, first = p.from.findIndex((x, n) => p.to[n] > x); // (what comes before that isn't on the page, like "Picture:")
    reached = 0;
    mark(); tell(wordAt(p, first, undefined, at(i).lang)); emit();
  }
  /** Goes on from the word it is at, with a new speed or voice. */
  function afresh() {
    cancel(fresh);
    if (!playing) return;
    fresh = later(() => {
      const p = here();
      if (!p) return;
      const from = p.from[reached] ?? p.place[0];
      max = rate < 1 ? LONGEST_SLOW : LONGEST;
      k = Math.max(0, at(i).pieces.findIndex((x) => x.place[1] > from));
      begin(0, Math.max(0, here()!.from.findIndex((x) => x >= from)));
    }, REST_MS);
  }
  /** To another sentence. Past the end of a passage or a section, that end doesn't count any more. */
  function go(n: number, p: number) {
    i = n; k = p; ended = null;
    const place = here()!.place[0];
    if (place >= until) until = Infinity;
    if (limit && "offset" in limit && place >= limit.offset) limit = null;
    again();
  }
  const underWay = () => k > 0 || (playing && Date.now() - begunAt > UNDER_WAY_MS);

  const narrator: Narrator = {
    get blocks() { return stops().map((s) => s.el); },
    indexAt(node) {
      const all = stops(), n = all.findIndex((s) => s.el.contains(node));
      if (n >= 0) return n;
      const after = all.findIndex((s) => node.compareDocumentPosition(s.el) & Node.DOCUMENT_POSITION_FOLLOWING);
      return after >= 0 ? after : Math.max(0, all.length - 1);
    },
    play() {
      if (!active && !seek(host.here())) return;
      start();
    },
    pause() { if (!playing) return; clock(); halt(); playing = false; synth?.cancel(); emit(); },
    toggle() { if (playing) narrator.pause(); else narrator.play(); },
    stop() {
      if (!active) return;
      clock(); halt();
      if (playing) synth?.cancel();
      playing = active = false; ended = null; until = Infinity; i = k = 0;
      tell(null); mark(); emit();
    },
    playAt(offset, end = Infinity) {
      if (!seek(offset)) return;
      until = end > offset ? end : Infinity;
      if (limit && "offset" in limit && offset >= limit.offset) limit = null;
      start();
    },
    next() { const n = active ? find(i + 1, 1, stops()[i].note) : -1; if (n >= 0) go(n, 0); },
    prev() {
      if (!active) return;
      const n = underWay() ? i : find(i - 1, -1, stops()[i].note);
      go(n < 0 ? i : n, 0);
    },
    skip(by) {
      if (!active) return;
      const ps = at(i).pieces, first = ps.findLastIndex((x, n) => n <= k && x.first), on = ps.findIndex((x, n) => n > k && x.first);
      if (by > 0) { if (on >= 0) go(i, on); else narrator.next(); return; }
      if (k > first || (playing && Date.now() - begunAt > UNDER_WAY_MS)) { go(i, first); return; }
      if (first > 0) { go(i, ps.findLastIndex((x, n) => n < first && x.first)); return; }
      const n = find(i - 1, -1, stops()[i].note);
      if (n < 0) go(i, 0); else go(n, at(n).pieces.findLastIndex((x) => x.first));
    },
    at: () => (active ? word ?? here()?.place ?? null : null),
    lang,
    setRate(r) { if (r === rate) return; rate = r; emit(); if (elsewhere()) paid!.rate(here() ? paceAt(here()!) : r); else if (state().mode === "speech") afresh(); },
    setPaid(voice) {
      if (voice === paid) return;
      paid?.stop();
      if (playing) synth?.cancel();
      paid = voice; paidFailed = false;
      emit(); afresh();
    },
    setVoice(name, hand = false) {
      if (name === voiceName && !hand) return;
      voiceName = name; byHand = hand && !!name;
      // Picked by hand: it gets a try, whatever was found out before.
      if (hand) { mute = false; chance = true; }
      if (useless.delete(name)) sorted.clear();
      emit(); afresh();
    },
    voices(others = false) {
      const own = fitting(lang());
      return (others ? installed().filter((v) => !own.includes(v)) : own).map((v) => ({ name: v.name, lang: v.lang, local: v.localService }));
    },
    setMarks(m) { if (m.word === marks.word && m.sentence === marks.sentence) return; marks = m; mark(); },
    stopAfter(when) { limit = when && ("minutes" in when ? { ms: when.minutes * 60_000 } : when); spent = 0; since = Date.now(); emit(); },
    sample() {
      if (!synth || playing || (!active && !seek(host.here()))) return;
      const { lang: want, pieces } = at(i), v = voiceFor(want), busy = synth.speaking || synth.pending;
      if (silence(want)) return;
      const u = live = new win.SpeechSynthesisUtterance(pieces[k].say);
      if (v) u.voice = v;
      u.lang = v?.lang?.replace("_", "-") || want;
      u.rate = rate;
      cancel(timer);
      synth.cancel();
      if (busy) timer = later(() => synth.speak(u), BREATH_MS); else synth.speak(u);
    },
    state,
    // Silences and forgets everything (the engine is going away).
    destroy() {
      halt();
      if (live) synth?.cancel();
      playing = active = false; live = null;
      doc.removeEventListener("visibilitychange", seen);
      win.removeEventListener("online", back);
      synth?.removeEventListener?.("voiceschanged", changed);
      marked?.classList.remove("kit-reading");
      if (host.hasHighlights) { CSS.highlights.delete("kit-said"); CSS.highlights.delete("kit-word"); }
    },
  };
  return narrator;
}
