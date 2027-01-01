// Text files from before UTF-8: which alphabet were they written in? Only asked when the usual western reading looks
// wrong. The choices the preview offers, and how well a reading fits its alphabet.

/** What can be chosen, by the languages it is for. Some are written in two ways: the better fitting one is taken. */
export const ENCODINGS: { id: string; name: string; ways: string[] }[] = [
  { id: "western", name: "Western European", ways: ["windows-1252"] },
  { id: "old-western", name: "Western European, from an old Mac or DOS", ways: ["macintosh", "cp850"] },
  { id: "central", name: "Polish, Czech, Hungarian", ways: ["windows-1250", "iso-8859-2"] },
  { id: "cyrillic", name: "Russian, Ukrainian, Bulgarian", ways: ["windows-1251", "koi8-r"] },
  { id: "greek", name: "Greek", ways: ["windows-1253"] },
  { id: "turkish", name: "Turkish", ways: ["windows-1254"] },
  { id: "arabic", name: "Arabic, Persian", ways: ["windows-1256"] },
  { id: "hebrew", name: "Hebrew", ways: ["windows-1255"] },
  { id: "japanese", name: "Japanese", ways: ["shift_jis", "euc-jp"] },
  { id: "chinese", name: "Chinese, simplified", ways: ["gb18030"] },
  { id: "chinese-traditional", name: "Chinese, traditional", ways: ["big5"] },
  { id: "korean", name: "Korean", ways: ["euc-kr"] },
];

/** The old DOS code page for western Europe, which browsers don't know: what its upper 128 bytes stand for. */
const DOS = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0";

/** The text read in one way, or null when the bytes can't be that. */
function readAs(b: Uint8Array, way: string): string | null {
  if (way === "cp850") {
    const out: string[] = [];
    for (let i = 0; i < b.length; i += 8192) out.push(String.fromCharCode(...Array.from(b.subarray(i, i + 8192), (c) => (c < 128 ? c : DOS.charCodeAt(c - 128)))));
    return out.join("");
  }
  // A long text is cut in the middle of a letter at the end of a sample: that is not held against it.
  try { return new TextDecoder(way, { fatal: /jis|euc|gb|big5/.test(way) }).decode(b); } catch { return null; }
}

const WEST = /[äöüßéèêàâçîôûñáíóúìòùãõøåæœëïÿÄÖÜÉÈÀÇÑÅÆØ¿¡’‘“”„‚–—…«»°€£§·×]/g;
const CENTRAL = /[ąćęłńśźżóčďěňřšťůžőűáéíýúöüäôĺľŕĄĆĘŁŃŚŹŻÓČĎĚŇŘŠŤŮŽŐŰÁÉÍ’‘“”„–—…]/g;
/** The letters each writing uses most, small ones: read the wrong way, a text is full of rare letters and capitals. */
const USUAL: Record<string, RegExp> = {
  "windows-1252": WEST, macintosh: WEST, cp850: WEST, "windows-1250": CENTRAL, "iso-8859-2": CENTRAL,
  "windows-1251": /[оеаинтсрвлкмдпуяыьб]/g, "koi8-r": /[оеаинтсрвлкмдпуяыьб]/g,
  "windows-1253": /[αοιετνσςηράίέόύήώάκπμυλρ]/g, "windows-1254": /[çğışöüâîÇĞİŞÖÜ’‘“”–—…]/g,
  "windows-1256": /[اليونمرهدتبكعسفأحقة]/g, "windows-1255": /[יוהלאמרתבשנעדכםחפ]/g,
  shift_jis: /[\u3041-\u3096\u3001\u3002\u30a1-\u30fc]/g, "euc-jp": /[\u3041-\u3096\u3001\u3002\u30a1-\u30fc]/g, "euc-kr": /[\uac00-\ud7a3]/g,
  gb18030: /[的一是在不了有和人这中大为上个国我以要他时来用们生到作地于出就分对成会可主发年动同工也能下过子说产种面而方后多定行学法所民得经十三之进着等部度家电力里如水化高自二理起小物现实量都两体制机当使点从业本去把性好应开它合还因由其些然前外天政四日那社义事平形相全表间样与关各重新线内数正心反你明看原又么利比或但质气第向道命此变条只没结解问意建月公无系军很情者最立代想已通并提直题党程展五果料象员革位入常文总次品式活设及管特件长求老头基资边流路级少图山统接知较将组见计别她手角期根论运农指口门。，]/g,
  big5: /[的一是在不了有和人這中大為上個國我以要他時來用們生到作地於出就分對成會可主發年動同工也能下過子說產種面而方後多定行學法所民得經十三之進著等部度家電力裡如水化高自二理起小物現實量都兩體制機當使點從業本去把性好應開它合還因由其些然前外天政四日那社義事平形相全表間樣與關各重新線內數正心反你明看原又麼利比或但質氣第向道命此變條只沒結解問意建月公無系軍很情者最立代想已通並提直題黨程展五果料象員革位入常文總次品式活設及管特件長求老頭基資邊流路級少圖山統接知較將組見計別她手角期根論運農指口門。，]/g,
};

const count = (s: string, r: RegExp) => (s.match(r) ?? []).length;

const LATIN = new Set(["western", "old-western", "central", "turkish"]);
/** Chinese has thousands of signs: the most used ones are a smaller share of a text than the letters of an alphabet. */
const WEIGHT: Record<string, number> = { gb18030: 1.5, big5: 1.5 };

/** From 1 (every letter beyond the plain ones is one this writing uses) down to less than nothing. */
function fit(text: string, id: string, way: string): number {
  const beyond = count(text, /[^\x00-\x7f]/g) || 1;
  // Controls and box drawings, a capital inside a word, and in other alphabets a word that is half western.
  const odd = count(text, /[\u0080-\u009f\ue000-\uf8ff\ufffd\u2500-\u25ff]/g) + count(text, /\p{Ll}(?=\p{Lu}\p{Ll})/gu) + (LATIN.has(id) ? 0 : count(text, /[a-z](?![\x00-\x7f])\p{L}/giu));
  return (count(text, USUAL[way]) * (WEIGHT[way] ?? 1) - odd * 3) / beyond;
}

/** Does the western reading of these bytes look like another alphabet? */
export function looksWrong(western: string): boolean {
  const beyond = count(western, /[^\x00-\x7f]/g);
  if (!beyond) return false;
  const letters = count(western, /\p{L}/gu);
  if (count(western, /(?![\x00-\x7f])\p{L}/gu) > letters * 0.3) return true;
  // Signs in the middle of words ("Za¿ó³æ", "Stra§e"), and letters that here mostly stand for Turkish ones.
  const icelandic = count(western, /(?<!\p{L})(og|að|það|ekki|við)(?!\p{L})/gu) > 2;
  const strange = count(western, /(?<=\p{L})(?![\x00-\x7f’‘–—…·ªº°\u00ad\u00a0])[^\p{L}\p{M}\s](?=\p{L})/gu) + count(western, /[\u0080-\u009f]/g) + count(western, /\p{Ll}(?=\p{Lu}\p{Ll})/gu) + (icelandic ? 0 : count(western, /[ðþýÐÞÝ]/g));
  return strange > 1 && strange > beyond * 0.1;
}

export interface Best { id: string; way: string }

/** The best reading among the ways of one choice. */
export function bestOf(b: Uint8Array, only: string): Best {
  const sample = b.subarray(0, 60_000), ways = ENCODINGS.find((e) => e.id === only)?.ways ?? ["windows-1252"];
  const scored = ways.map((way) => {
    let text = readAs(sample, way);
    // The sample may end half-way through a letter of two or more bytes.
    for (let cut = 1; text === null && cut < 4 && sample.length < b.length; cut++) text = readAs(sample.subarray(0, -cut), way);
    return { way, fit: text === null ? -Infinity : fit(text, only, way) };
  });
  // The first one listed keeps its place unless another is clearly better.
  const best = scored.reduce((a, z) => (z.fit > a.fit + 0.02 ? z : a));
  return { id: only, ...best };
}

/** Which alphabet the bytes are in, once the western reading looks wrong. Western again when nothing fits better. */
export function guessEncoding(b: Uint8Array): Best {
  const western = bestOf(b, "western") as Best & { fit: number };
  let best = western, top = 0.55;
  for (const { id } of ENCODINGS.slice(1)) {
    const found = bestOf(b, id) as Best & { fit: number };
    // In western letters another alphabet looks like many accents, so only other western-looking readings have to beat them.
    if (found.fit > top + 0.02 && (!LATIN.has(id) || found.fit > western.fit + 0.02)) { best = found; top = found.fit; }
  }
  return best;
}
export { readAs };
