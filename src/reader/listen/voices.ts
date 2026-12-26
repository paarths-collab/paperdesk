// The browser's voices: which of them can read a text, the best one first, and what to call them.
import { langName, placeName } from "./language";

// macOS novelty voices (Albert, Bad News, …) come after every other voice on the device.
const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|pipe organ|superstar|trinoids|whisper|wobble|zarvox)\b/i;
const tag = (v: SpeechSynthesisVoice) => String(v.lang || "").replace(/_/g, "-").toLowerCase();

/**
 * The voices for a language, best first. Voices on this device come first: they work without a connection, what is
 * read stays here, and they say which word they are at. (Online ones, such as Chrome's "Google US English", often
 * don't, and long text can cut off.) Then the better-sounding ones, your region's, the system default.
 */
export function voicesFor(all: SpeechSynthesisVoice[], lang: string, region = ""): SpeechSynthesisVoice[] {
  const want = lang.toLowerCase(), base = want.split("-")[0];
  const near = want.includes("-") ? want : region.toLowerCase();
  const score = (v: SpeechSynthesisVoice) => (v.localService ? 0 : 100) + (NOVELTY.test(v.name) ? 50 : 0) + (/natural|premium|enhanced|neural/i.test(v.name) ? 0 : 8)
    + (tag(v) === near ? 0 : 4) + (v.default ? 0 : 2) + (/samantha|daniel|karen|moira|serena/i.test(v.name) ? 0 : 1);
  return all.filter((v) => tag(v).split("-")[0] === base).sort((a, b) => score(a) - score(b));
}

/** What people would call a voice: "Zira, United States" for "Microsoft Zira - English (United States)". */
export function nameOf(v: Pick<SpeechSynthesisVoice, "name" | "lang">): string {
  const plain = v.name.replace(/^Microsoft\s+/i, "").replace(/\s+-\s+.*$/, "").replace(/\s*Online\s*\(Natural\)/i, " (natural)").replace(/\s*\([^()]*\([^()]*\)\)$/, "").trim() || v.name;
  const place = placeName(v.lang), has = (part: string) => plain.toLowerCase().includes(part.toLowerCase());
  // "Google UK English" and "English United States" say it all already.
  return !place || has(place) || has(langName(v.lang)) || has(ownName(v.lang)) ? plain : `${plain}, ${place}`;
}
/** "हिन्दी" for "hi-IN". */
function ownName(tag: string): string {
  const base = tag.split(/[-_]/)[0];
  try { return new Intl.DisplayNames([base], { type: "language" }).of(base) ?? base; } catch { return base; }
}
