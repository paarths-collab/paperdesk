import { describe, expect, it } from "vitest";
import { plain, understand, type Order } from "./orders";

const c = (id: string) => ({ kind: "command", id }) as Order;
const k = (kind: string) => ({ kind }) as Order;

/** What is said, and what it must be read as. */
const SAID: [Order, string][] = [
  [c("next"), "next|Next.|next please|go on|skip|move on|aage|aage badho|zara aage chalo|agla|आगे|आगे बढ़ो|अगला वाक्य"],
  [c("previous"), "go back|previous sentence|again|say that again|repeat|peeche|phir se|fir se|dobara|पीछे|फिर से|दोबारा"],
  [c("next-section"), "next chapter|next section|agla chapter|agla adhyay|अगला अध्याय"],
  [c("previous-section"), "previous chapter|pichla section|पिछला भाग"],
  [k("play"), "play|read|resume|continue|read to me|please read aloud|padho|sunao|chalu karo|पढ़ो|सुनाओ|चालू करो"],
  [k("pause"), "pause|stop|be quiet|ruko|ruk jao|bas|band karo|chup|रुको|बस|बंद करो|चुप"],
  [c("faster"), "faster|speed up|read faster please|tez|tez padho|jaldi|तेज़|तेज़ करो"],
  [c("slower"), "slower|slow down|too fast|dheere|zara dheere padho|धीरे|धीरे पढ़ो"],
  [c("bookmark"), "bookmark this|bookmark it|add bookmark|bookmark karo|बुकमार्क करो"],
  [c("explain"), "explain this|explain that|I don't understand|samjhao|samjha do|samajh nahi aaya|समझाओ|समझ नहीं आया|what does this mean"],
  [c("recap"), "recap|what happened so far|story so far|ab tak kya hua|अब तक क्या हुआ"],
  [c("sentence"), "one sentence at a time|sentence mode|ek ek vakya|एक एक वाक्य"],
  [c("digest"), "main points|summarise|mukhya baatein|मुख्य बातें"],
  [c("who"), "who is who|kaun kaun hai|कौन कौन है"],
  [k("bigger"), "bigger text|make the text... bigger|bigger|zoom in|bada karo|akshar bade karo|अक्षर बड़े करो"],
  [k("smaller"), "smaller text|zoom out|chhota karo|छोटा करो"],
  [k("darker"), "darker|dark mode|night mode|andhera karo|अंधेरा करो"],
  [k("lighter"), "lighter|light mode|ujala karo|उजाला करो"],
  [k("time-left"), "how long is left|how much is left|time left|kitna bacha hai|kitni der aur|कितना बचा है"],
  [k("important"), "highlight this sentence as important|mark as important|this is important|zaroori hai|महत्वपूर्ण|ज़रूरी है"],
  [c("undo"), "undo|undo that|wapas lo|वापस लो"],
  [c("done"), "mark as finished|padh liya|खत्म"],
  [{ kind: "stop-in", minutes: 10 }, "stop in ten minutes|stop in 10 minutes|pause after ten minutes|das minute mein band karo|दस मिनट में बंद करो|१० मिनट बाद रुको"],
  [{ kind: "stop-in", minutes: 5 }, "stop reading in five mins|paanch minute baad ruk jao"],
  [{ kind: "define", word: "entropy" }, "what does entropy mean|what does entropy mean?|meaning of entropy|define entropy|look up entropy|entropy ka matlab kya hai|entropy matlab kya"],
  [{ kind: "define", word: "ऊर्जा" }, "ऊर्जा का मतलब क्या है|ऊर्जा मतलब क्या"],
  [{ kind: "note", text: "ask Ravi about this" }, "note: ask Ravi about this|add a note ask Ravi about this|Note, ask Ravi about this|note karo ask Ravi about this|नोट: ask Ravi about this"],
  [k("yes"), "yes|send it|haan|हाँ"],
  [k("no"), "no|cancel|rehne do|नहीं"],
];

const QUESTIONS = ["why is the sky blue?", "how does memory work", "who wrote this", "what is the author's point", "kya yeh sach hai", "yeh kyun hota hai", "क्या यह सच है", "लेखक ऐसा क्यों कहता है", "is this true?", "when did it happen"];
const NONSENSE = ["purple monkey dishwasher", "lorem ipsum dolor", "banana", "the weather in the hills", "asdf qwer", "kamal ka phool", "नीला हाथी", "mumble mumble", "seven green bottles", "tralala"];
const NEAR: [string, Order][] = [["nex", c("next")], ["fastr", c("faster")], ["bookmrk", c("bookmark")], ["smaler text", k("smaller")], ["paus", k("pause")], ["samjao", c("explain")], ["could you maybe go back a bit", c("previous")]];

const rows = SAID.flatMap(([order, all]) => all.split("|").map((said) => [said, order] as const));

describe("what is said to the reader", () => {
  it("has at least 150 phrases to go on, in three languages", () => {
    expect(rows.length + QUESTIONS.length + NONSENSE.length + NEAR.length).toBeGreaterThanOrEqual(150);
  });
  it.each(rows)("reads “%s”", (said, order) => {
    expect(understand(said)).toEqual({ order, near: [] });
  });
  it.each(QUESTIONS)("takes “%s” as a question for the AI, words kept", (said) => {
    expect(understand(said).order).toEqual({ kind: "ask", question: said });
  });
  it.each(NONSENSE)("does nothing on “%s”", (said) => {
    expect(understand(said)).toEqual({ order: null, near: [] });
  });
  it.each(NEAR)("asks about “%s” rather than doing it", (said, order) => {
    const got = understand(said);
    expect(got.order).toBeNull();
    expect(got.near[0]).toEqual(order);
  });
  it("does nothing on silence, and keeps an order made only of small words", () => {
    expect(understand("  ")).toEqual({ order: null, near: [] });
    expect(plain("please the")).toBe("please the");
  });
  it("leaves a time out of reason alone", () => {
    expect(understand("stop in 9000 minutes").order).toBeNull();
  });
});

describe("asking for a note", () => {
  it.each(["note", "note likho", "नोट लिखो", "note please", "note this", "make a note please", "note that down", "note it down", "take a note", "नोट करो", "note likho please",
    "note banao", "note bana do", "नोट बनाओ", "note likh do", "make a note of this", "add a note to this sentence", "नोट बना दो", "note kar do na", "add a note to this sentence:"])("“%s” opens one and saves none of those words", (said) => {
    expect(understand(said).order).toEqual({ kind: "command", id: "note" });
  });
  it.each([["note this is the main point", "this is the main point"], ["note likho Ravi se poochna", "Ravi se poochna"], ["note: down with it all", "down with it all"],
    ["note: do it for me", "do it for me"], ["note you can do it", "you can do it"], ["note - this", "this"], ["add a note to this sentence: check the date", "check the date"], ["note that you can do it", "you can do it"], ["note likh do: doodh lana", "doodh lana"]])("keeps the words of “%s”", (said, text) => {
    expect(understand(said).order).toEqual({ kind: "note", text });
  });
});
