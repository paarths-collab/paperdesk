// One form for the different forms of a word, so that a question finds what a text says in other forms of the same
// words: "habit" and "habits", "procrastinate" and "procrastination", "आदत" and "आदतें". English goes by Martin
// Porter's steps of 1980, Hindi by leaving off the usual endings. Words of other languages stay as they are.
// These forms are for comparing only and never shown: many of them aren't words.

// ── English ──

/** The word as consonants and vowels: "study" → "ccvcv". A y after a consonant sounds like a vowel. */
const shape = (w: string): string => { let s = ""; for (const c of w) s += "aeiou".includes(c) || (c === "y" && s.endsWith("c")) ? "v" : "c"; return s; };
/** Porter's measure: how often a vowel is followed by a consonant, roughly the number of syllables that count. */
const beats = (w: string): number => shape(w).match(/v+c/g)?.length ?? 0;
const hasVowel = (w: string): boolean => shape(w).includes("v");
const doubled = (w: string): boolean => /([^aeiou])\1$/.test(w);
/** Ends like "hop" or "fil": an e was probably dropped there. */
const short = (w: string): boolean => shape(w).endsWith("cvc") && !/[wxy]$/.test(w);

type Ending = [ending: string, becomes: string];
const list = (s: string): Ending[] => s.split(" ").map((x) => { const [a, b = ""] = x.split(":"); return [a, b]; });
// Longest endings first where one is the end of another.
const SECOND = list("ational:ate ization:ize iveness:ive fulness:ful ousness:ous tional:tion biliti:ble entli:ent ousli:ous ation:ate alism:al aliti:al iviti:ive enci:ence anci:ance izer:ize abli:able alli:al ator:ate logi:log eli:e");
const THIRD = list("icate:ic ative alize:al iciti:ic ical:ic ness ful");
const FOURTH = list("ement ance ence able ible ment ant ent ion ism ate iti ous ive ize al er ic ou");

/** Takes off the first ending that fits, when enough of the word is left. */
function off(w: string, endings: Ending[], least: number): string {
  for (const [end, to] of endings) {
    if (!w.endsWith(end)) continue;
    const rest = w.slice(0, -end.length);
    return beats(rest) > least && (end !== "ion" || /[st]$/.test(rest)) ? rest + to : w;
  }
  return w;
}

function english(w: string): string {
  if (w.endsWith("sses") || w.endsWith("ies")) w = w.slice(0, -2);
  else if (w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  if (w.endsWith("eed")) { if (beats(w.slice(0, -3)) > 0) w = w.slice(0, -1); }
  else {
    const rest = w.endsWith("ed") ? w.slice(0, -2) : w.endsWith("ing") ? w.slice(0, -3) : "";
    if (rest && hasVowel(rest)) w = /(at|bl|iz)$/.test(rest) ? rest + "e" : doubled(rest) && !/[lsz]$/.test(rest) ? rest.slice(0, -1) : beats(rest) === 1 && short(rest) ? rest + "e" : rest;
  }
  if (w.endsWith("y") && hasVowel(w.slice(0, -1))) w = w.slice(0, -1) + "i";
  w = off(off(off(w, SECOND, 0), THIRD, 0), FOURTH, 1);
  if (w.endsWith("e")) { const rest = w.slice(0, -1), n = beats(rest); if (n > 1 || (n === 1 && !short(rest))) w = rest; }
  return w.endsWith("ll") && beats(w) > 1 ? w.slice(0, -1) : w;
}

// ── Hindi ──

const HINDI_ENDINGS = ("ाएंगी ाएंगे ाऊंगी ाऊंगा ाएगी ाएगा ाओगी ाओगे एंगी ेंगी एंगे ेंगे ूंगी ूंगा ातीं नाओं नाएं ताओं ताएं ियां ियों " +
  "ाकर ाइए ाईं ाया ेगी ेगा ोगी ोगे ाने ाना ाते ाती ाता तीं ाओं ाएं ुओं ुएं ुआं कर ाओ िए ाई ाए ने नी ना ते ीं ती ता ां ों ें ो े ू ु ी ि ा").split(" ");
/** The same Hindi word is often typed in several ways: हिन्दी and हिंदी, with or without a dot under a letter. */
export const plainHindi = (w: string): string => w.normalize("NFC").replace(/[\u200c\u200d\u093c]/g, "").replace(/ँ/g, "ं").replace(/[ङञणनम]्(?=[क-ह])/g, "ं");
function hindi(w: string): string {
  const plain = plainHindi(w);
  for (const end of HINDI_ENDINGS) if (plain.endsWith(end) && plain.length - end.length >= 2) return plain.slice(0, -end.length);
  return plain;
}

/** The form of a word to compare by. Give it in small letters, without accents (see `fold`). */
export function stem(word: string): string {
  const w = word.replace(/'s?$/, "").replace(/'/g, "");
  if (/^[a-z]+$/.test(w)) return w.length > 2 ? english(w) : w;
  return /[\u0900-\u097f]/.test(w) ? hindi(w) : w;
}
