// The language of a text: what its file says, or a guess from its letters and most common words. Only a clear guess
// counts; with nothing clear the language stays unknown. Read-aloud picks its voice by it.

/** Letters that belong to one language, or nearly. */
const LETTERS: [RegExp, string][] = [
  [/[\u3040-\u30ff]/g, "ja"], [/[\uac00-\ud7af]/g, "ko"], [/[\u4e00-\u9fff]/g, "zh"], [/\p{Script=Devanagari}/gu, "hi"], [/\p{Script=Bengali}/gu, "bn"], [/\p{Script=Gurmukhi}/gu, "pa"],
  [/\p{Script=Gujarati}/gu, "gu"], [/\p{Script=Oriya}/gu, "or"], [/\p{Script=Tamil}/gu, "ta"], [/\p{Script=Telugu}/gu, "te"], [/\p{Script=Kannada}/gu, "kn"], [/\p{Script=Malayalam}/gu, "ml"],
  [/\p{Script=Sinhala}/gu, "si"], [/\p{Script=Thai}/gu, "th"], [/\p{Script=Arabic}/gu, "ar"], [/\p{Script=Hebrew}/gu, "he"], [/\p{Script=Greek}/gu, "el"], [/\p{Script=Cyrillic}/gu, "ru"],
  [/\p{Script=Georgian}/gu, "ka"], [/\p{Script=Armenian}/gu, "hy"], [/\p{Script=Khmer}/gu, "km"], [/\p{Script=Myanmar}/gu, "my"], [/\p{Script=Ethiopic}/gu, "am"], [/\p{Script=Latin}/gu, ""],
];
/** Small words that turn up in every few sentences. */
const COMMON: Record<string, string> = {
  en: "the of and to in that it is was he for with as his on be at by had not are but from have they which you were her she this an",
  es: "de la que el en y los se del las un por con no una su para es al lo como más pero sus le ha era muy cuando",
  fr: "de la le et les des en un du une que est pour qui dans par plus pas au sur ne se ce il sont mais comme avec elle je nous",
  de: "der die und in den von zu das mit sich des auf für ist im dem nicht ein eine als auch es an er hat aus sie nach wird bei ich",
  it: "di che e la il un a per è in una sono mi ho lo ma le si ti con come da ci questo qui hai del non più della gli",
  pt: "de que o a e do da em um para é com não uma os no se na por mais as dos como mas foi ao ele das tem seu sua",
  nl: "de van een het en in is dat op te zijn met voor niet aan er om ook als dan maar bij hij uit door naar heeft hebben ze wordt",
  sv: "och i att det som en på är av för med till den har de inte om ett han men var jag sig från vi så kan när",
  da: "og i at det som en på er af for med til den har de ikke om et han men var jeg sig fra vi så kan der blev",
  pl: "w i na z się nie do to że jest o jak po ale od za co przez dla już tym jego być tylko był czy ich może",
  tr: "bir ve bu için ile çok daha olarak gibi kadar sonra ne ama olan en var o ki da de değil her ben mi",
  id: "yang dan di ini itu dengan untuk tidak dari dalam akan pada juga ke karena tersebut bisa ada mereka lebih kata tahun sudah saya",
};
const WORDS = Object.entries(COMMON).map(([lang, list]) => [lang, new Set(list.split(" "))] as const);

/** Letters shared by several languages: the words or letters that tell them apart. */
function closer(lang: string, s: string): string {
  const n = (r: RegExp) => (s.match(r) ?? []).length;
  if (lang === "zh" && n(/[\u3040-\u30ff]/g) > n(/[\u4e00-\u9fff]/g) / 20) return "ja";
  if (lang === "hi" && n(/(?<!\p{L})(आहे|आणि|नाही|होते|मी|हे)(?!\p{L})/gu) > n(/(?<!\p{L})(है|हैं|और|का|की|के|में|था)(?!\p{L})/gu)) return "mr";
  if (lang === "ar") return n(/[ٹڈڑںےہ]/g) > 2 ? "ur" : n(/[پچژگ]/g) > 2 ? "fa" : "ar";
  if (lang === "ru" && n(/[іїєґ]/gi) > n(/[ыэъё]/gi)) return "uk";
  return lang;
}

function byLetters(s: string): { lang: string; share: number } {
  const seen = LETTERS.map(([r, lang]) => ({ lang, n: (s.match(r) ?? []).length })), all = seen.reduce((t, x) => t + x.n, 0);
  const top = seen.reduce((a, b) => (b.n > a.n ? b : a));
  return all < 20 ? { lang: "", share: 0 } : { lang: top.lang && closer(top.lang, s), share: top.n / all };
}

/** A guess from the text ("" when it isn't clear). */
export function guessLanguage(text: string): string {
  // From a little way in: what comes first is often a title page or a notice in another language.
  const from = Math.min(2000, Math.floor(text.length / 4)), s = text.slice(from, from + 12_000);
  const letters = byLetters(s);
  if (letters.lang) return letters.share > 0.5 ? letters.lang : "";
  const words = s.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 12) return "";
  const score = WORDS.map(([lang, set]) => ({ lang, n: words.filter((w) => set.has(w)).length / words.length })).sort((a, b) => b.n - a.n);
  return score[0].n >= 0.15 && score[0].n > score[1].n * 1.25 ? score[0].lang : "";
}

/** The language a file names, as a tidy tag ("en_US" → "en-US", "eng" → "en"), or "" when it says nothing useful. */
export function languageTag(said: string | null | undefined): string {
  const s = String(said ?? "").trim().replace(/_/g, "-");
  if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(s) || /^(und|mul|zxx|mis)$/i.test(s)) return "";
  try { return Intl.getCanonicalLocales(s)[0]; } catch { return ""; }
}

/** What the file says, unless its letters clearly say something else (files made in haste are all "en"). */
export function languageOf(said: string | null | undefined, text: string): string {
  const tag = languageTag(said), guess = guessLanguage(text);
  if (!tag || !guess) return tag || guess;
  const plain = byLetters(text.slice(0, 12_000)), latin = !plain.lang;
  const wrong = latin ? NOT_LATIN.has(tag.split("-")[0]) && !/-Latn\b/i.test(tag) : tag.split("-")[0] !== guess && !(SHARED[guess] ?? []).includes(tag.split("-")[0]);
  return wrong ? guess : tag;
}
const NOT_LATIN = new Set(LETTERS.map(([, l]) => l).filter(Boolean));
/** Languages written in the same letters as the one guessed: there the file knows better. */
const SHARED: Record<string, string[]> = {
  hi: ["mr", "ne", "sa", "kok", "mai", "bho", "doi"], mr: ["hi", "ne", "sa", "kok"], bn: ["as"], zh: ["yue", "ja", "lzh"], ar: ["fa", "ur", "ps", "sd", "ug", "ckb"], ur: ["ar", "fa", "ks", "sd", "ps", "pa"], fa: ["ar", "ur", "ps"],
  ru: ["uk", "bg", "sr", "mk", "be", "kk", "ky", "mn", "tg"], uk: ["ru", "bg", "be", "rue"], he: ["yi"], am: ["ti"], el: ["grc"], ko: ["okm"],
};
