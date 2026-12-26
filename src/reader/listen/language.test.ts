import { describe, expect, it } from "vitest";
import { guessLang, langHere, langName, placeName } from "./language";
import { nameOf } from "./voices";

describe("the language of a text", () => {
  it.each([
    ["en", "Everyone loses the thread now and then. You reach the bottom of a page and nothing on it has stayed with you, which is not a failure of character."],
    ["hi", "पढ़ना एक आदत है। हर दिन थोड़ा पढ़ने से मन शांत रहता है। शुरुआत छोटी रखें।"],
    ["mr", "वाचन ही एक चांगली सवय आहे आणि ती रोज जोपासली पाहिजे."],
    ["de", "Die Aufmerksamkeit ist wie ein Licht, das auf eine Stelle fällt und den Rest im Dunkeln lässt. Das ist nicht schlimm."],
    ["fr", "La mémoire est une chose fragile: on ne retient pas ce que l’on lit, mais ce que l’on pense dans les moments qui suivent."],
    ["es", "La memoria es una cosa frágil y no recordamos lo que leemos, sino lo que pensamos en los días que siguen por la mañana."],
    ["pt", "A memória é uma coisa frágil e não nos lembramos do que lemos, mas do que pensamos com calma nos dias que se seguem para todos."],
    ["it", "La memoria è una cosa fragile: non ricordiamo quello che leggiamo, ma quello che pensiamo nei giorni che seguono con gli altri."],
    ["nl", "Het geheugen is een kwetsbaar ding en we onthouden niet wat we lezen, maar wat we denken op de dagen die volgen met anderen."],
    ["ru", "Внимание похоже на луч света: он освещает одно место и оставляет остальное в темноте."],
    ["uk", "Увага схожа на промінь світла: він освітлює одне місце і залишає решту в темряві, її не видно."],
    ["ur", "پڑھنا ایک عادت ہے۔ ہر روز تھوڑا پڑھنے سے ذہن پرسکون رہتا ہے۔"],
    ["ja", "読書は習慣です。毎日少しずつ読むと、心が落ち着きます。"],
    ["zh", "阅读是一种习惯。每天读一点，心就会平静下来。"],
    ["ko", "읽기는 습관입니다. 매일 조금씩 읽으면 마음이 차분해집니다."],
    // These share small words with English ("a", "is", "on", "do", "for", "at").
    ["hu", "Az olvasás egy szokás, és nem is nehéz, ha az ember minden nap egy kicsit olvas. Ez volt a titok."],
    ["fi", "Lukeminen on tapa, ja se ei ole vaikeaa. Hän oli iloinen, mutta myös väsynyt, kun ilta tuli."],
    ["pl", "Czytanie to nawyk i nie jest trudne, jak się czyta co dzień. To jest tak proste, że się nie chce wierzyć."],
    ["cs", "Čtení je zvyk a není to nic těžkého, když se do toho člověk pustí. Byl to dobrý den a já jsem se smál."],
    ["da", "Det er en vane at læse, og det er ikke svært. Jeg læser for det meste om aftenen, når der er ro på."],
    ["sv", "Att läsa är en vana och det är inte svårt. Jag läser ett kapitel på kvällen, och det är som att vila."],
    ["nb", "Å lese er en vane, og det er ikke vanskelig. Jeg leser et kapittel på kvelden, og det er som å hvile av og til."],
    ["ro", "Cititul este un obicei și nu este greu, pentru că se face din plăcere. Cartea pe care o citesc este la mine în casă."],
    ["tr", "Okumak bir alışkanlık ve çok zor bir şey değil. Bu kitap bana daha iyi geldi, çünkü onun gibi olan ne var ki."],
    ["id", "Membaca adalah kebiasaan yang baik dan tidak sulit untuk dilakukan. Buku ini dari teman saya di kota itu."],
    ["vi", "Đọc sách là một thói quen tốt và không khó. Những cuốn sách này của một người bạn đã cho tôi trong mùa hè."],
  ])("tells %s from its letters and small words", (lang, text) => { expect(guessLang(text)).toBe(lang); });

  it("says nothing rather than something wrong when there is too little to go by", () => {
    expect(guessLang("")).toBe("");
    expect(guessLang("OK 42")).toBe("");
    expect(guessLang("Lorem ipsum dolor sit amet consectetur adipiscing elit")).toBe("");
  });

  it.each([
    "There is a small sound a pencil makes. Scribes left notes.", "It is a pity. A dog is a dog.", "I do so on Monday. To do: a cake.",
    "Go on for a while. Look at a tree, then at a stone.", "Mara’s notes, Tomas’s boat, a lamp.",
  ])("never takes a few English words for another language: %s", (text) => { expect(["", "en"]).toContain(guessLang(text)); });

  it("names languages and places as people do", () => {
    expect(langName("hi-IN")).toBe("Hindi");
    expect(placeName("en-GB")).toBe("United Kingdom");
    expect(placeName("en_US")).toBe("United States");
    expect(placeName("en")).toBe("");
  });

  it("reads a paragraph in its own language when its letters are of another script, and keeps to the item's otherwise", () => {
    const hindi = "ध्यान एक दीपक की तरह है जो थोड़ी सी जगह को रोशन करता है।", english = "Attention is a lamp that lights a small place, and this is all that we have.";
    expect(langHere(hindi, "en")).toBe("hi");
    expect(langHere(english, "hi")).toBe("en");
    expect(langHere("दिमाग़ को इंग्लिश में brain कहते हैं, और focus को ध्यान।", "hi")).toBe("hi");
    expect(langHere(english, "en-GB")).toBe("en-GB");
    // Too little to go by, or letters that belong to the item's language.
    expect(langHere("ध्यान", "en")).toBe("en");
    expect(langHere("読書は習慣です。毎日少しずつ読むと、心が落ち着きます。", "ja")).toBe("ja");
  });
});

describe("the name of a voice", () => {
  it.each([
    ["Microsoft Zira - English (United States)", "en-US", "Zira, United States"],
    ["Microsoft Aria Online (Natural) - English (United States)", "en-US", "Aria (natural), United States"],
    ["Daniel (Enhanced)", "en-GB", "Daniel (Enhanced), United Kingdom"],
    ["Eddy (English (UK))", "en-GB", "Eddy, United Kingdom"],
    ["Google UK English Female", "en-GB", "Google UK English Female"],
    ["Google हिन्दी", "hi-IN", "Google हिन्दी"],
    ["English United States", "en_US", "English United States"],
    ["Lekha", "hi-IN", "Lekha, India"],
    ["Amira", "ms", "Amira"],
  ])("%s", (name, lang, said) => { expect(nameOf({ name, lang })).toBe(said); });
});
