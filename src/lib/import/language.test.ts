import { describe, expect, it } from "vitest";
import { guessLanguage, languageOf, languageTag } from "./language";

const TEXT = {
  en: "It was a bright cold day in April, and the clocks were striking thirteen. He was on his way home, but he had not gone far when it began to rain.",
  hi: "राम ने अपनी किताब खोली और पढ़ना शुरू किया। बाहर बारिश हो रही थी, लेकिन उसे इसकी कोई चिंता नहीं थी। कमरे में एक दीपक जल रहा था।",
  mr: "त्याने पुस्तक उघडले आणि वाचायला सुरुवात केली. बाहेर पाऊस पडत होता, पण त्याला काळजी नाही. हे घर मोठे आहे आणि शांत आहे.",
  de: "Es war ein kalter Tag im April, und die Uhren schlugen dreizehn. Er ging nach Hause, aber er war noch nicht weit gekommen, als es zu regnen begann.",
  fr: "C’était une belle journée d’avril et les horloges sonnaient treize heures. Il est rentré chez lui, mais il n’était pas encore loin quand la pluie est tombée sur la ville.",
  es: "Era un día frío de abril y los relojes daban las trece. Volvía a su casa por la calle, pero no había llegado muy lejos cuando empezó a llover en la ciudad.",
  ru: "Был холодный ясный апрельский день, и часы пробили тринадцать. Он шёл домой, но не успел уйти далеко, когда начался дождь.",
  ja: "春の寒い日のことだった。時計が十三時を打っていた。彼は家に帰る途中だったが、まだ遠くまで行かないうちに雨が降り始めた。",
  zh: "那是四月里一个寒冷而晴朗的日子，时钟正敲十三点。他正在回家的路上，但还没走多远就下起了雨。街道上空无一人。",
  ur: "اپریل کا ایک سرد دن تھا اور گھڑیاں تیرہ بجا رہی تھیں۔ وہ گھر جا رہا تھا لیکن ابھی زیادہ دور نہیں گیا تھا کہ بارش شروع ہو گئی۔",
};

describe("guessLanguage", () => {
  for (const [lang, text] of Object.entries(TEXT)) it(`knows ${lang}`, () => expect(guessLanguage(text)).toBe(lang));
  it("says nothing when it isn't clear", () => {
    expect(guessLanguage("")).toBe("");
    expect(guessLanguage("OK 42")).toBe("");
    expect(guessLanguage("const total = items.reduce(sum, zero); return total; let left = window.scroll; export default left; if left then break; done")).toBe("");
    expect(guessLanguage(TEXT.en.slice(0, 80) + TEXT.hi.slice(0, 60) + TEXT.ru.slice(0, 70))).toBe("");
  });
});

describe("languageOf", () => {
  it("tidies what the file says", () => {
    expect(languageTag("en_US")).toBe("en-US");
    expect(languageTag("eng")).toBe("en");
    expect(languageTag("HIN")).toBe("hi");
    expect(languageTag("und")).toBe("");
    expect(languageTag("English")).toBe("");
    expect(languageTag(null)).toBe("");
  });
  it("trusts the file, except when the letters clearly say otherwise", () => {
    expect(languageOf("en-GB", TEXT.en)).toBe("en-GB");
    expect(languageOf("cy", TEXT.en)).toBe("cy");
    expect(languageOf("en", TEXT.hi)).toBe("hi");
    expect(languageOf("ne", TEXT.hi)).toBe("ne");
    expect(languageOf("hi", TEXT.en)).toBe("en");
    expect(languageOf("hi-Latn", "Main ghar ja raha hoon aur mujhe bahut kaam karna hai, lekin baarish ho rahi hai.")).toBe("hi-Latn");
    expect(languageOf("", TEXT.fr)).toBe("fr");
    expect(languageOf("", "1 2 3")).toBe("");
  });
});
