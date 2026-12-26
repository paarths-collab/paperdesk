// Which words of a sentence to ask for. `gapQuestion` finds figures and what the text keeps talking about. In English
// the sentence itself tells more: what is being explained ("Photosynthesis is the process…"), a name that is given to
// something, the thing a phrase is about ("like a spotlight"). The plain verbs around them ("works", "loses") ask little.
import { gapQuestion, keyTerms } from "../../lib/gist";
import { words } from "../../lib/sentences";

export interface Gap { front: string; back: string }

const set = (s: string) => new Set(s.split(" "));
/** After these comes a thing: "a …", "of …", "with …". */
const OPENS = set("a an the this that these those my your his her its our their no some any every each another both of in on at to from for by with without within into onto over under between among through during before after against about around across along like as than per one two three four five six seven eight nine ten eleven twelve");
/** These stand between such a word and the thing: "a small area". */
const BETWEEN = set("new old good better best great big large small long short high low first second third last next own same other few many several little more most less least such very");
/** After these too, but there it may be something that is done as well: "is Canberra", "is called". */
const IS = set("is are was were");
/** Before one of these, the start of a sentence says what it is about ("Working memory can…"). Before another verb, where that ends can't be told ("Glucose enters…"). */
const HELPS = set("is are was were has have had can could will would may might must should does did");
/** They fit almost anywhere, so a blank for one of them asks nothing. */
const LIGHT = set("myself yourself himself herself ourselves yourselves themselves feel feels felt seem seems seemed become becomes became happen happens happened help helps helped need needs needed try tries tried start starts started stop stops stopped turn turns turned begin begins began leave leaves left bring brings brought call calls called mean means meant ask asks asked hold holds held stay stays stayed move moves moved show shows showed lose loses lost different real certain possible usually actually simply instead together somewhere everywhere anywhere itself now today tomorrow yesterday whatever whoever whichever whenever wherever somebody anybody everybody nobody none else works worked figure table chapter");

const WORD = "\\p{L}[\\p{L}\\p{M}’'-]*", THE = "(?:(?:the|a|an)\\s+)?";
const NAME = `[“"‘']?(${WORD}(?:\\s+${WORD}){0,2}?)[”"’']?(?=\\s*(?:[.,;:!?)]|$)|\\s+(?:who|whose|that|which|and|or|but|because|when|where|in|on|at|by|for|to|with|from|as|is|was|are|were|has|had|have|will|can)\\b)`;
/** "a boy called Finn who…", "is known as the testing effect"; not "They called Anna". */
const CALLED = new RegExp(`(?<!\\b(?:i|you|he|she|it|we|they|who)\\s)\\b(?:called|named|known as|termed)\\s+${THE}${NAME}`, "iu");
/** "call this the testing effect", "call the experience mind wandering" */
const CALLS = new RegExp(`\\bcall(?:s|ed)?\\s+(?:this|that|it|these|them|(?:the|this|that|these|those|his|her|their|our|its)\\s+${WORD})\\s+${THE}${NAME}`, "iu");
/** "A black hole is a region of space where…": what is explained is what to ask for. */
const EXPLAINED = new RegExp(`^[“"‘']?${THE}(${WORD}(?:\\s+${WORD}){0,2}?)\\s+(?:(?:is|are)\\s+(?:an?|the|any|one\\s+of)\\s+(?!same\\b)|refers?\\s+to\\s|means\\s)`, "iu");
/** A number that only counts pages, or belongs to where something was published. */
const ONLY_A_NUMBER = /(?:[([][^)\]]*|\b(?:fig(?:ure)?s?|tables?|chapters?|sections?|steps?|pages?|pp?|no|parts?|versions?|volumes?|vol)\.?\s*)$/i;

const bare = (w: string) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").replace(/[’']s$/u, "");
/** One form for a word and its plural. */
const one = (w: string) => (w.length > 4 && /[^su]s$/.test(w) ? w.slice(0, -1) : w);
const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

interface Word { a: number; b: number; w: string; low: string; says: boolean; stops: boolean; aside: boolean; again: boolean }
function read(s: string): Word[] {
  let depth = 0;
  const list = words(s).map(([a, b]): Word => {
    const raw = s.slice(a, b), w = bare(raw), low = w.toLowerCase(), aside = depth > 0 || /^[([]/.test(raw);
    depth = Math.max(0, depth + (raw.match(/[([]/g)?.length ?? 0) - (raw.match(/[)\]]/g)?.length ?? 0));
    return { a, b, w, low, aside, says: !LIGHT.has(low) && keyTerms(w, 1).length > 0, stops: /[^\p{L}\p{M}\p{N}’'-]$/u.test(raw), again: false };
  });
  // A sentence that says the word again gives the answer away.
  for (const x of list) x.again = list.some((y) => y !== x && one(y.low) === one(x.low));
  return list;
}

/** The words that are the thing of their phrase: "a limited [resource]", "in the [kitchen] answered". */
function things(list: Word[]): Set<number> {
  const out = new Set<number>();
  let open: "" | "start" | "is" | "thing" = "start", run: number[] = [];
  const close = (next?: Word) => {
    if (open === "start" && !(next && HELPS.has(next.low))) run = [];
    while (run.length > (open === "is" ? 0 : 1) && /(?:ed|ly|ing)$/.test(list[run[run.length - 1]].low)) run.pop();
    if (run.length) out.add(run[Math.min(run.length, 3) - 1]);
    run = []; open = "";
  };
  list.forEach((x, i) => {
    if (OPENS.has(x.low) || IS.has(x.low)) { close(x); open = IS.has(x.low) ? "is" : "thing"; }
    else if (x.says) { if (open) run.push(i); }
    else if (!BETWEEN.has(x.low)) close(x);
    if (x.stops) close();
  });
  close();
  return out;
}

/** The sentence with the words left out that say the most, or null when there is nothing worth asking. */
export function tellingGap(sentence: string, about: string, lang: string): Gap | null {
  const plain = gapQuestion(sentence, about, lang);
  if (!plain || !/^en\b/i.test(lang)) return plain;
  const s = plain.front.replace(/[{}]/g, ""), list = read(s), end = Math.max(1, list.length - 1);
  const cut = (a: number, b: number): Gap => ({ front: `${s.slice(0, a)}{{${s.slice(a, b)}}}${s.slice(b)}`, back: s.slice(a, b) });

  const named = CALLS.exec(s) ?? CALLED.exec(s);
  if (named && keyTerms(named[1].split(/\s/)[0], 1).length) { const a = named.index + named[0].lastIndexOf(named[1]); return cut(a, a + named[1].length); }
  const explained = EXPLAINED.exec(s);
  if (explained) {
    const a = explained[0].indexOf(explained[1]), b = a + explained[1].length, its = list.filter((x) => x.b > a && x.a < b), rest = list.filter((x) => x.a > b);
    if (rest.length > 4 && its.every((x) => x.says && !x.again)) return cut(a, b);
  }
  if (/^\d/.test(plain.back) && !ONLY_A_NUMBER.test(plain.front.slice(0, plain.front.indexOf("{{")))) return plain;

  const thing = things(list);
  const often = (w: string) => about.match(new RegExp(`(?<![\\p{L}\\p{N}])${literal(one(w))}(?:e?s)?(?![\\p{L}\\p{N}])`, "giu"))?.length ?? 0;
  const isName = (i: number) => i > 0 && /^\p{Lu}/u.test(list[i]?.w ?? "") && !/[.!?…:]["”’)]*\s*$/.test(s.slice(0, list[i].a));
  let best = -1, top = 0;
  list.forEach((x, i) => {
    if (!i || !x.says || x.aside || x.again) return; // a blank at the very start gives no hold
    // What comes late in a sentence is what is new in it.
    const v = (1 + Math.log2(1 + often(x.low))) * (x.w.length > 7 ? 1.2 : 1) * (thing.has(i) ? 2 : 0.8) * (isName(i) ? 1.5 : 1) * (/...est$/.test(x.low) && list[i - 1].low === "the" ? 1.4 : 1) * (1 + 0.5 * (i / end));
    if (v > top) { top = v; best = i; }
  });
  if (best < 0) return plain;
  let from = best, to = best;
  // A name in several words is one name, and two words that stand together elsewhere too ("working memory") are one term.
  if (isName(best)) { while (isName(from - 1) && !list[from - 1].stops) from--; while (isName(to + 1) && !list[to].stops) to++; }
  else if (best > 1 && list[best - 1].says && !list[best - 1].stops && about.toLowerCase().includes(`${list[best - 1].low} ${one(list[best].low)}`)) from--;
  return cut(list[from].a, list[to].b);
}
