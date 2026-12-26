// Which language a text is in. The choice of the voice depends on it, and many saved pages don't tell. Letters settle
// it for most scripts; for those written in Latin letters the small words do ("und", "que", "het"). Nothing is looked
// up anywhere: a few lists and a count. A wrong guess would be worse than none, so it is only made when it is plain.

const SCRIPTS: readonly (readonly [script: string, lang: string])[] = [
  ["Devanagari", "hi"], ["Bengali", "bn"], ["Gurmukhi", "pa"], ["Gujarati", "gu"], ["Oriya", "or"], ["Tamil", "ta"], ["Telugu", "te"], ["Kannada", "kn"],
  ["Malayalam", "ml"], ["Sinhala", "si"], ["Arabic", "ar"], ["Hebrew", "he"], ["Cyrillic", "ru"], ["Greek", "el"], ["Armenian", "hy"], ["Georgian", "ka"],
  ["Ethiopic", "am"], ["Thai", "th"], ["Lao", "lo"], ["Khmer", "km"], ["Myanmar", "my"], ["Hangul", "ko"], ["Han", "zh"],
];
/** Letters or words that only one of the languages sharing a script has. */
const NEIGHBOURS: Record<string, readonly (readonly [RegExp, string])[]> = {
  hi: [[/(?:^|\s)(?:आहे|आणि|होते|नाही)(?=\s|[।.,]|$)/u, "mr"], [/(?:^|\s)(?:छ|छन्|गर्न|पनि)(?=\s|[।.,]|$)/u, "ne"]],
  ar: [[/[ٹڈڑںے]/u, "ur"], [/[پچژگ]/u, "fa"]],
  ru: [[/[іїєґ]/iu, "uk"], [/[ђћџљњ]/iu, "sr"]],
  bn: [[/[ৰৱ]/u, "as"]],
};
/** Small words that turn up in almost every sentence of a language. (English has all of its own that mean something
 *  else elsewhere, such as "a", "is", "on" and "for": otherwise a short English text could pass for Hungarian.) */
const SMALL: Record<string, string> = {
  en: "the and of to is that was with are this which have from not they a an in on for at by as be it s he his her we you i do or but so",
  de: "der die und das nicht ist ein eine mit von den zu sich auch auf",
  fr: "le les des et est une dans que pour pas qui sur du ce au",
  es: "el los las de que y en una por con para es se del como",
  pt: "os as do da em uma para com não que é ao dos mais como",
  it: "il di che è un una per non sono della del con gli nel più",
  nl: "de het een en van is dat niet op te zijn voor met ook wordt",
  sv: "och att det som en är på av för med inte den till ett jag",
  da: "og det at en er til på af for med ikke den der jeg et",
  nb: "og det å en er til på av for med ikke som jeg et har",
  fi: "ja on ei se että oli hän ovat mutta kun niin myös olla tai kuin",
  pl: "i w na z się nie że do to jest jak od po co tak",
  cs: "a je se na v že to s do pro jako by ale jsem jsou",
  ro: "și de la în cu nu pe este mai din pentru sau care o a",
  hu: "a az és hogy nem is egy de ez meg volt mint van már csak",
  tr: "ve bir bu da de için ile çok olarak daha gibi olan ne var en",
  id: "yang dan di dengan untuk ini itu dari tidak pada adalah dalam ke akan oleh",
  vi: "và của là có không được trong một người cho với các những này đã",
};
const LISTS = Object.entries(SMALL).map(([lang, words]) => [lang, new Set(words.split(" "))] as const);

const count = (text: string, pattern: string) => (text.match(new RegExp(pattern, "gu")) ?? []).length;

/** The language of some text ("hi", "de") going by its beginning, or "" when it can't be told. */
export function guessLang(all: string): string {
  const text = all.slice(0, 4000), letters = count(text, "\\p{L}");
  if (letters < 12) return "";
  // Japanese mixes three scripts; only it has kana.
  if (count(text, "[\\p{Script=Hiragana}\\p{Script=Katakana}]") > letters * 0.1) return "ja";
  if (count(text, "\\p{Script=Latin}") < letters * 0.6) {
    const [n, lang] = SCRIPTS.reduce<[number, string]>((best, [script, lang]) => { const n = count(text, `\\p{Script=${script}}`); return n > best[0] ? [n, lang] : best; }, [0, ""]);
    return n > letters * 0.3 ? NEIGHBOURS[lang]?.find(([sign]) => sign.test(text))?.[1] ?? lang : "";
  }
  const words = text.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  const [best, second] = LISTS.map(([lang, list]) => ({ lang, hits: words.filter((w) => list.has(w)) })).sort((a, b) => b.hits.length - a.hits.length);
  const plain = new Set(best.hits).size >= 3 && best.hits.length >= words.length * 0.08 && best.hits.length > second.hits.length;
  return plain ? best.lang : "";
}

/** "Hindi" for "hi" (the tag itself when the browser doesn't know its name). */
export function langName(tag: string): string {
  try { return new Intl.DisplayNames(["en"], { type: "language" }).of(tag.split(/[-_]/)[0]) ?? tag; } catch { return tag; }
}
/** "United Kingdom" for "en-GB", "" when the tag names no place. */
export function placeName(tag: string): string {
  const region = /[-_]([A-Za-z]{2}|\d{3})(?=[-_]|$)/.exec(tag)?.[1]?.toUpperCase();
  try { return region ? new Intl.DisplayNames(["en"], { type: "region" }).of(region) ?? "" : ""; } catch { return ""; }
}

const LATIN = /\p{Script=Latin}/gu, LETTER = /\p{L}/gu;
/** The language of one paragraph: the item's, unless its letters are of another script (a Hindi verse in an English essay). */
export function langHere(paragraph: string, item: string): string {
  const text = paragraph.slice(0, 4000);
  const letters = text.match(LETTER)?.length ?? 0, latin = text.match(LATIN)?.length ?? 0;
  const own = SCRIPTS.some(([, lang]) => lang === item.split("-")[0]) || /^(ja|mr|ne|ur|fa|uk|sr|as|bg|be|mk|yi)\b/.test(item);
  if (letters < 12 || (own ? latin < letters * 0.9 : latin > letters * 0.5)) return item;
  return guessLang(text) || (own ? "en" : item);
}
