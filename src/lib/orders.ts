// What someone says to the reader, in English, Hindi or both mixed ("aage badho", "फिर से", "samjhao"), read as one
// of the things it can do. Pure: words in, an order out. Nothing is guessed at quietly: what only comes near is asked
// about ("Did you mean …?"), and a question is offered to the AI, not sent.
import type { CommandId } from "./commands";

export type Order =
  | { kind: "command"; id: CommandId }
  | { kind: "play" } | { kind: "pause" }
  | { kind: "bigger" } | { kind: "smaller" } | { kind: "darker" } | { kind: "lighter" }
  | { kind: "stop-in"; minutes: number }
  | { kind: "time-left" }
  | { kind: "important" }
  | { kind: "note"; text: string }
  | { kind: "define"; word: string }
  | { kind: "ask"; question: string }
  | { kind: "yes" } | { kind: "no" };

export interface Understood {
  /** What to do, when it is clear. */
  order: Order | null;
  /** Else what was perhaps meant, to ask about. */
  near: Order[];
}

/** Words that change nothing: politeness, and the little words around an order. */
const SMALL = new Set(("please plz pls kindly the a an can could would will you u me my for now just it this that hey okay ok so um uh paperdesk " +
  "zara jara thoda thora ji na to yaar bhai mujhe mere liye isko ise yeh ye " +
  "ज़रा जरा थोड़ा थोडा कृपया जी ना तो मुझे मेरे लिए इसे इसको यह ये").split(" "));

const tidy = (s: string) => s.normalize("NFC").toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
/** Without the small words. (An order made of nothing but small words stays as it is.) */
export function plain(s: string): string {
  const all = tidy(s), words = all.split(" ").filter((w) => !SMALL.has(w));
  return words.length ? words.join(" ") : all;
}

const cmd = (id: CommandId): Order => ({ kind: "command", id });
/** Each order, with the ways of saying it, separated by "|". */
const PHRASES: [Order, string][] = [
  [cmd("next"), "next|next sentence|next line|go on|go forward|skip|skip ahead|move on|carry on to next|aage|aage badho|aage chalo|agla|agla vakya|agli line|आगे|आगे बढ़ो|आगे चलो|अगला|अगला वाक्य"],
  [cmd("previous"), "previous|previous sentence|go back|back one|last sentence|say again|say that again|again|repeat|read that again|peeche|piche|peeche jao|wapas|phir se|fir se|dobara|phir se bolo|पीछे|पीछे जाओ|वापस|फिर से|दोबारा|फिर से बोलो|पिछला वाक्य"],
  [cmd("next-section"), "next section|next chapter|next part|next heading|skip section|agla section|agla chapter|agla adhyay|agla bhag|अगला अध्याय|अगला भाग|अगला खंड"],
  [cmd("previous-section"), "previous section|previous chapter|previous part|last chapter|pichla section|pichla chapter|pichla bhag|पिछला अध्याय|पिछला भाग|पिछला खंड"],
  [cmd("back"), "back to where i was|where was i|go back to where i was|wapas wahin|jahan tha wahan jao|वहीं वापस|जहाँ था वहाँ जाओ"],
  [cmd("forward"), "forward again|redo jump|wapas aage|फिर आगे"],
  [cmd("contents"), "contents|table of contents|show contents|chapters|show chapters|index|vishay suchi|chapter dikhao|सूची|विषय सूची|अध्याय दिखाओ"],
  [cmd("search"), "search|find|search text|find in page|khojo|dhundo|dhoondo|खोजो|ढूंढो|ढूँढो"],
  [cmd("bookmark"), "bookmark|bookmark here|bookmark place|add bookmark|save place|mark place|bookmark karo|yahan nishaan lagao|बुकमार्क|बुकमार्क करो|यहाँ निशान लगाओ"],
  [{ kind: "play" }, "play|read|read aloud|start|start reading|resume|continue|carry on|listen|read to me|padho|padhkar sunao|sunao|chalu karo|shuru karo|chalao|पढ़ो|पढ़कर सुनाओ|सुनाओ|चालू करो|शुरू करो|चलाओ"],
  [{ kind: "pause" }, "pause|stop|stop reading|be quiet|quiet|hush|ruko|ruk jao|bas|band karo|chup|chup raho|रुको|रुक जाओ|बस|बंद करो|चुप|चुप रहो"],
  [cmd("faster"), "faster|read faster|speed up|quicker|go faster|tez|tez karo|tez padho|jaldi|jaldi padho|तेज़|तेज|तेज़ करो|तेज पढ़ो|जल्दी पढ़ो"],
  [cmd("slower"), "slower|read slower|slow down|go slower|too fast|dheere|dheere padho|dhire|aahista|धीरे|धीरे पढ़ो|धीमे|आहिस्ता"],
  [cmd("explain"), "explain|explain this|explain that|i dont understand|what does mean here|samjhao|samjha do|samajh nahi aaya|matlab samjhao|समझाओ|समझा दो|समझ नहीं आया|मतलब समझाओ"],
  [cmd("recap"), "recap|what happened so far|what has happened|story so far|remind me|ab tak kya hua|अब तक क्या हुआ|याद दिलाओ"],
  [cmd("digest"), "main points|key points|summarise|summarize|summary of part|mukhya baatein|saar batao|मुख्य बातें|सार बताओ|सारांश"],
  [cmd("overview"), "what is about|what is this about|overview|kis bare mein hai|kiske baare mein hai|किस बारे में है"],
  [cmd("sentence"), "one sentence at a time|sentence mode|one line at a time|ek ek vakya|ek baar mein ek vakya|एक एक वाक्य|एक बार में एक वाक्य"],
  [cmd("speed"), "speed reading|speed read|one word at a time|tez reading|एक एक शब्द"],
  [cmd("ways"), "ways to read|other ways|another way|padhne ke tarike|पढ़ने के तरीके"],
  [cmd("guide"), "highlighting|follow along|dynamic highlighting|guide|गाइड"],
  [cmd("spotlight"), "spotlight|dim rest|स्पॉटलाइट"],
  [cmd("bionic"), "bold beginnings|bionic|bionic reading"],
  [cmd("ruler"), "ruler|reading ruler|line ruler|रूलर"],
  [cmd("finger"), "finger tracking|follow finger|follow my finger"],
  [cmd("translate"), "translate|translation|translate this|anuvad|anuvad karo|अनुवाद|अनुवाद करो"],
  [cmd("simpler"), "simpler|simpler words|simplify|make simpler|easy words|aasan shabdon mein|aasan karo|आसान शब्दों में|आसान करो"],
  [cmd("podcast"), "two people talk about|talk about it|conversation|podcast|do log baat karein|पॉडकास्ट|दो लोग बात करें"],
  [cmd("rescue"), "help|reading help|i am stuck|im stuck|i am lost|im lost|madad|madad karo|मदद|मदद करो|मैं अटक गया"],
  [cmd("check"), "check|quiz me|test me|check what i remember|ask me questions|sawal pucho|मुझसे सवाल पूछो|सवाल पूछो|क्विज़"],
  [cmd("teach"), "explain it back|let me explain|main samjhata hoon|मैं समझाता हूँ"],
  [cmd("session"), "start session|short session|start a short session|सेशन शुरू करो"],
  [cmd("actions"), "what can i do|what can i do with|actions|kya kar sakta hoon|क्या कर सकता हूँ"],
  [cmd("visual"), "show as picture|picture|diagram|draw|chitra dikhao|चित्र दिखाओ|चित्र बनाओ"],
  [cmd("who"), "who is who|people|characters|kaun kaun hai|कौन कौन है|पात्र"],
  [cmd("focus"), "focus|focus mode|full screen|no distractions|dhyan mode|फोकस|फोकस मोड"],
  [cmd("text"), "text settings|text size|font|colours|colors|text and colours|अक्षर सेटिंग"],
  [cmd("panel"), "side panel|panel|open panel|साइड पैनल"],
  [cmd("shortcuts"), "shortcuts|keyboard shortcuts|what can i say|commands"],
  [cmd("done"), "mark as finished|finished|i have finished|done reading|khatam|padh liya|पढ़ लिया|खत्म|ख़त्म"],
  [cmd("highlight"), "highlight|highlight selection|highlight selected words|highlight karo|हाइलाइट करो|हाइलाइट"],
  [cmd("mark"), "highlight sentence|highlight line|mark sentence|mark line|line highlight karo|वाक्य हाइलाइट करो"],
  [{ kind: "important" }, "highlight as important|highlight sentence as important|mark as important|important|this is important|zaroori hai|important hai|zaroori mark karo|ज़रूरी है|जरूरी है|महत्वपूर्ण|ज़रूरी निशान लगाओ"],
  [cmd("note"), "add note|write note|note likho|नोट लिखो"],
  [cmd("voice-note"), "say note|voice note|record note|bol kar note|आवाज़ नोट"],
  [cmd("ask"), "ask|ask ai|question|i have a question|sawal hai|सवाल है"],
  [cmd("card"), "flashcard|make flashcard|make card|card banao|कार्ड बनाओ"],
  [cmd("task"), "make action|add task|make task|kaam banao|काम बनाओ"],
  [cmd("define"), "define|look up|meaning|look up word|matlab|मतलब|अर्थ"],
  [cmd("undo"), "undo|take back|undo that|wapas lo|hatao|वापस लो|हटाओ"],
  [cmd("redo"), "redo|put back|फिर लगाओ"],
  [{ kind: "bigger" }, "bigger|bigger text|larger text|make bigger|make text bigger|bigger letters|zoom in|increase text size|bada karo|bade akshar|akshar bade karo|बड़ा करो|अक्षर बड़े करो|बड़े अक्षर"],
  [{ kind: "smaller" }, "smaller|smaller text|make smaller|make text smaller|smaller letters|zoom out|decrease text size|chhota karo|chota karo|akshar chhote karo|छोटा करो|अक्षर छोटे करो"],
  [{ kind: "darker" }, "darker|dark mode|night mode|make darker|andhera karo|kala karo|अंधेरा करो|डार्क मोड|रात वाला मोड"],
  [{ kind: "lighter" }, "lighter|light mode|brighter|day mode|make lighter|ujala karo|roshni karo|उजाला करो|लाइट मोड"],
  [{ kind: "time-left" }, "how long is left|how much is left|how long left|time left|how much longer|how many minutes left|kitna bacha hai|kitna time bacha hai|kitni der aur|कितना बचा है|कितना समय बचा है|कितनी देर और"],
  [{ kind: "yes" }, "yes|yeah|yep|send|send it|haan|ha|bhejo|हाँ|हां|भेजो"],
  [{ kind: "no" }, "no|nope|cancel|never mind|nahi|nahin|rehne do|नहीं|रहने दो"],
];

const TABLE = new Map<string, Order>();
for (const [order, phrases] of PHRASES) for (const p of phrases.split("|")) { const key = plain(p); if (!TABLE.has(key)) TABLE.set(key, order); }

const NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, che: 6, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, dus: 10, pandrah: 15, bees: 20, tees: 30,
  एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, पांच: 5, छह: 6, सात: 7, आठ: 8, नौ: 9, दस: 10, पंद्रह: 15, बीस: 20, तीस: 30,
};
const MINUTES = "(?:minutes?|mins?|minat|मिनट)";
const STOP_IN = [
  new RegExp(`^(?:stop|pause|turn off|sleep)(?: reading)? (?:in|after) (\\S+) ${MINUTES}$`, "u"),
  new RegExp(`^(\\S+) ${MINUTES} (?:mein|me|baad|में|बाद)(?: mein| में)? (?:band|ruk|rok|बंद|रुक|रोक)\\S*(?: \\S+)?$`, "u"),
];
const numberIn = (word: string) => NUMBERS[word] ?? (/^\p{Nd}+$/u.test(word) ? Number(word.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))) : NaN);

const DEFINE = [
  /^(?:what does|whats|what do) (.{1,60}?) mean$/u,
  /^(?:meaning of|define|look up|what is the meaning of) (.{1,60})$/u,
  /^(.{1,60}?) (?:ka|ki|का|की) (?:matlab|arth|meaning|मतलब|अर्थ)(?: kya| क्या)?(?: hai| hota hai| है| होता है)?(?: batao| बताओ)?$/u,
  /^(.{1,60}?) (?:matlab|मतलब) (?:kya|क्या)(?: hai| hota hai| है| होता है)?$/u,
];
const NOTE = /^\s*(?:(?:please|add a|make a|take a|write a)\s+)?(?:note\s+karo|note(?:\s+(?:down|that))?|नोट(?:\s+करो)?)(?=$|[\s:,\-–])(.*)$/iu;
/** "Note likho …": the verb is part of asking, not of the note. */
const WRITE = /^(?:likho|likh do|लिखो|लिख दो)(?:\s*[:,\-–]\s*|\s+)/iu;
/** What may follow "note" and still be only asking for one: "bana do", "of this", "to this sentence". Whole phrases,
 *  not loose words: "you can do it" is something to write down. */
const ASKING = new RegExp(`^(?:(?:${[
  "(?:(?:of|to|on|for|about) )?(?:this|that)(?: (?:sentence|line|paragraph|word|passage|part|page))?",
  "it|down|here|one|for me|mere liye|मेरे लिए|यहाँ|यहां",
  "(?:bana|likh|kar)(?: (?:do|lo|dijiye|lijiye|de))|banao|likho|karo",
  "(?:बना|लिख|कर)(?: (?:दो|लो|दीजिए|लीजिए|दे))|बनाओ|लिखो|करो",
  "please|plz|pls|now|zara|jara|ji|na|ज़रा|जरा|कृपया|जी|ना",
].join("|")})(?: |$))*$`, "u");
const QUESTION = /^(?:what|why|how|who|whom|when|where|which|is|are|was|were|does|do|did|can|could|should|kya|kyun|kyon|kaise|kaun|kab|kahan|क्या|क्यों|कैसे|कौन|कब|कहाँ|कहां)\b|(?:^|\s)(?:kya|kyun|kyon|kaise|kaun|क्या|क्यों|कैसे|कौन)(?=\s|$)/u;

/** How many letters would have to change. */
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return 9;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** Orders that come near: a slip of a letter or two, or an order said with words around it. */
function nearTo(said: string): Order[] {
  const found: { order: Order; how: number }[] = [], words = said.split(" ");
  const allowed = said.length < 3 ? 0 : said.length < 9 ? 1 : 2;
  for (const [phrase, order] of TABLE) {
    if (order.kind === "yes" || order.kind === "no") continue;
    const slip = distance(said, phrase);
    if (slip <= allowed) found.push({ order, how: slip });
    else if (words.length <= 6 && phrase.length > 4 && ` ${said} `.includes(` ${phrase} `)) found.push({ order, how: 3 });
  }
  const seen = new Set<string>();
  return found.sort((a, b) => a.how - b.how).map((f) => f.order).filter((o) => { const k = JSON.stringify(o); return !seen.has(k) && !!seen.add(k); }).slice(0, 2);
}

/** The order in what came after "note". After a colon or a dash it is always the note itself. */
function noteFrom(rest: string): Order {
  const after = rest.trim().replace(WRITE, "").replace(/^,\s*/u, ""), mark = /^([^:]*?)\s*(?::|^[-–])\s*(.*)$/u.exec(after);
  if (mark && ASKING.test(tidy(mark[1]))) return mark[2] ? { kind: "note", text: mark[2] } : cmd("note");
  return ASKING.test(tidy(after)) ? cmd("note") : { kind: "note", text: after };
}

export function understand(heard: string): Understood {
  const sure = (order: Order): Understood => ({ order, near: [] });
  const said = heard.replace(/\s+/g, " ").trim().replace(/[.!।]+$/u, "");
  if (!said) return { order: null, near: [] };
  const all = tidy(said), short = plain(said);
  const known = TABLE.get(all) ?? TABLE.get(short);
  if (known) return sure(known);
  // What follows "note" is the person's own words, kept as said. With none there, a note is opened for them.
  const note = NOTE.exec(said);
  if (note) return sure(noteFrom(note[1]));
  for (const pattern of STOP_IN) {
    const m = pattern.exec(all) ?? pattern.exec(short), minutes = m ? numberIn(m[1]) : NaN;
    if (minutes >= 1 && minutes <= 240) return sure({ kind: "stop-in", minutes });
  }
  for (const pattern of DEFINE) {
    const m = pattern.exec(all), word = m && plain(m[1]);
    // "what does this mean" points at what is on the page, not at a word called "this".
    if (m && word && !SMALL.has(word)) return sure({ kind: "define", word });
    if (m) return sure(cmd("explain"));
  }
  // "Could you go back?" is an order politely put, not a question.
  const meant = all.replace(/^(?:can|could|would|will) (?:you|u) (?:(?:please|maybe|tell me) )*/u, "");
  if (QUESTION.test(meant) || (meant === all && /[?？]$/.test(said))) return sure({ kind: "ask", question: said });
  return { order: null, near: nearTo(short) };
}
