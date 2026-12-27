// Sentences that read like advice, found without AI: an instruction ("Put the phone in another room"), something said
// to the reader ("You should…", "Try …ing") and the same in Hindi. They are shown as they stand in the text, and only
// the person turns one into an action. Stories are full of "you must" between quotation marks, so speech doesn't count.
// When in doubt, leave it out: a list with nonsense in it is worse than a short one.
import { sentences, words } from "../../lib/sentences";

/** Verbs that open an instruction and are seldom anything else at the start of a sentence. */
const SURE = "keep|make|write|choose|put|ask|spend|try|avoid|pick|give|find|begin|remember|notice|practise|practice|decide|don[’']t|do not";
/** These can also be a noun or the start of a description ("Sleep is…", "Set in 1920"), so what follows must fit. */
const UNSURE = "silence|mute|take|set|start|stop|use|do|be|read|plan|schedule|turn|close|open|leave|walk|drink|sleep|review|break|focus|list|track|pause|breathe|listen|check|move|remove|add|switch|limit|test|explain|teach|sit|stand|go|get|let|save|cut|build|create|treat|learn|work|eat|rest|draw|mark|count|bring|note|share|call|send|wait|finish|repeat|space|say|tell|consider|replace|exercise|meditate|buy";
/** What an instruction goes on with: "take a walk", "stop and think", "read slowly". */
const FITS = /^(?:notifications|alerts|the|a|an|your|yourself|one|each|every|it|them|this|these|some|any|no|only|just|up|down|out|off|on|for|to|with|at|before|after|when|what|how|and|aside|back|care|breaks?|time|notes?|two|three|four|five|ten|not|all|more|less|fewer|their|someone|something|longer|\d+|\p{L}+ly|\p{L}+ing)\b/iu;
/** What may stand before the verb: "So, …", "Each evening, …", "When you sit down to read, …". */
const LEAD = /^(?:(?:so|then|also|instead|first|second|third|next|finally|now|today|tonight|tomorrow|please|and|but|or|rather)\b[\s,:]+|(?:every|each) (?:morning|day|evening|night|week)[\s,]+|(?:before|after|when|whenever|if|while|once|next time|at the (?:start|end)|instead of|rather than|to \p{L}+)\b[^,.;:]{0,70},\s*)*/iu;
const START = new RegExp(`^(${SURE}|${UNSURE})\\s+(\\S+)`, "iu");
const SHORT = new RegExp(`^(?:${UNSURE})\\s+\\p{L}+ly\\b`, "iu");
const SURE_VERB = new RegExp(`^(?:${SURE})$`, "iu");
const NEVER = /^(?:never|always)\s+(?!had\b|has\b|have\b|was\b|were\b|did\b|in\b|before\b|the\b|a\b)\p{L}+\s+\S/iu;
/** Said to the reader outright. */
const DIRECT = /\b(?:you|we) (?:should|shouldn[’']t|must|mustn[’']t|need to|have to|ought to|might want to|may want to|can try)(?![\p{L}’'])(?!\s+(?:have|be wondering)\b)/iu;
/** "…because each time you have to reach a little further" gives a reason; it asks for nothing. */
const REASON = /\b(?:because|since|when|each time|every time)\b[^,.;:]*?\b(?:you|we) (?:need to|have to)\b/giu;
const CUE = /\b(?:make sure|be sure to|remember to|make it a (?:habit|point|rule)|get into the habit of|try \p{L}+ing|it (?:helps|pays|is worth|is best|is better|is wise) (?:to\b|\p{L}+ing)|(?:a|one|the) (?:good|best|simple|useful) (?:way|habit|rule|idea) (?:is|to)|(?:I|we) (?:suggest|recommend|advise)|(?:should|must) (?:always|never)|(?:people|readers|students|learners) (?:should|must)|(?:the|a|one) (?:first|next) step is to)\b/iu;
const HINDI = /(?<![\p{L}\p{M}])(?:करें|कीजिए|कीजिये|करिए|रखें|रखिए|दें|दीजिए|लें|लीजिए|लिखें|लिखिए|पढ़ें|पढ़िए|सोचें|सोचिए|बनाएँ|बनाएं|बनाइए|अपनाएँ|अपनाएं|अपनाइए|बचें|बचिए|निकालें|निकालिए|रहें|रहिए|पूछें|पूछिए|बताएँ|बताएं|सीखें|सीखिए|देखें|देखिए|भूलें|डालें|जाएँ|जाएं|जाइए|पिएँ|पिएं|पीजिए|लगाएँ|लगाएं|लगाइए|चाहिए(?!\s+थ))(?![\p{L}\p{M}])/u;
/** Someone in a story talking. */
const SAID = /\b(?:said|says|asked|replied|whispered|shouted|cried|muttered|answered)\b/i;

/** The sentence without what people in it say. "" when the whole of it is somebody talking. */
function narration(s: string): string {
  const rest = s.replace(/“[^”]*”|"[^"]*"|«[^»]*»|(?<!\p{L})‘(?:[^’]|’(?=\p{L}))*’(?!\p{L})/gu, " ");
  // Half of a longer speech: it opens, or closes, in another sentence.
  return /^\s*[“"«‘]/u.test(rest) ? "" : rest.replace(/^[^“"«]*[”"»]/u, " ").trim();
}

/** How much a sentence reads like advice: 0 not at all, 3 plainly so. */
export function adviceScore(sentence: string, lang?: string): number {
  if (/[?？]["”’)\]]*$/.test(sentence)) return 0;
  const said = narration(sentence.replace(/^\s*(?:[•◦▪●*–—-]+|\(?\d{1,3}[.)])\s+/u, ""));
  const n = words(said, lang).length;
  // Two words are an instruction only as "Eat slowly."
  if (n < 2 || n > 60 || SAID.test(sentence)) return 0;
  if (/[\u0900-\u097f]/.test(said)) return HINDI.test(said) ? 3 : 0;
  const bare = said.replace(LEAD, "");
  if (n === 2) return SHORT.test(bare) ? 3 : 0;
  const start = START.exec(bare);
  if (start && (SURE_VERB.test(start[1]) || FITS.test(start[2]))) return 3;
  if (NEVER.test(bare) || DIRECT.test(said.replace(REASON, " "))) return 3;
  return CUE.test(said) ? 2 : 0;
}

export interface Advice { start: number; end: number; score: number }
interface Para { start: number; end: number; heading?: boolean }

/** The advice between two places of a text, paragraph by paragraph (headings are not sentences). With `most`, the
 *  plainest ones, in the order of the text. `first` stops at the first one, for "is there any?". */
export function findAdvice(text: string, paras: readonly Para[], from: number, to: number, { lang, most = 10, first = false }: { lang?: string; most?: number; first?: boolean } = {}): Advice[] {
  const found: Advice[] = [];
  for (const p of paras) {
    if (p.heading || p.end <= from || p.start >= to) continue;
    for (const [a, b] of sentences(text.slice(p.start, p.end), lang)) {
      const start = p.start + a, end = p.start + b;
      if (end <= from || start >= to) continue;
      const score = adviceScore(text.slice(start, end), lang);
      if (score) found.push({ start, end, score });
      if (score && first) return found;
    }
  }
  return found.length <= most ? found : [...found].sort((x, y) => y.score - x.score || x.start - y.start).slice(0, most).sort((x, y) => x.start - y.start);
}
