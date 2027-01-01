// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { formulaText } from "./formula";

const web = (inside: string, attrs = "") => formulaText(new DOMParser().parseFromString(`<body><math ${attrs}>${inside}</math>`, "text/html").querySelector("math")!);
const word = (inside: string) => formulaText(new DOMParser().parseFromString(`<m:oMath xmlns:m="m">${inside}</m:oMath>`, "application/xml").documentElement);
const r = (t: string) => `<m:r><m:rPr><m:sty m:val="p"/></m:rPr><m:t>${t}</m:t></m:r>`, box = (name: string, inside: string) => `<m:${name}>${inside}</m:${name}>`;

describe("formulaText", () => {
  it.each([
    ["a fraction", "<mfrac><mn>1</mn><mn>2</mn></mfrac>", "1/2"],
    ["longer parts", "<mfrac><mrow><mi>a</mi><mo>+</mo><mi>b</mi></mrow><mrow><mn>2</mn><mi>c</mi></mrow></mfrac>", "(a+b)/(2c)"],
    ["a fraction that touches", "<mi>A</mi><mo>=</mo><mfrac><mn>1</mn><mn>2</mn></mfrac><mi>b</mi><mi>h</mi>", "A=(1/2)bh"],
    ["ten and a half", "<mn>10</mn><mfrac><mn>1</mn><mn>2</mn></mfrac>", "10 1/2"],
    ["powers", "<msup><mi>x</mi><mn>2</mn></msup><mo>=</mo><msup><mn>10</mn><mrow><mo>-</mo><mn>6</mn></mrow></msup>", "x²=10⁻⁶"],
    ["other powers", "<msup><mi>e</mi><mrow><mi>k</mi><mi>x</mi></mrow></msup><mo>+</mo><msup><mi>x</mi><mi>a</mi></msup><mo>+</mo><msup><mfrac><mi>a</mi><mi>b</mi></mfrac><mn>2</mn></msup>", "e^(kx)+x^a+(a/b)²"],
    ["indices", "<msub><mi>a</mi><mn>1</mn></msub><mo>+</mo><msub><mi>v</mi><mtext>max</mtext></msub>", "a₁+v_max"],
    ["both", "<msubsup><mi>x</mi><mn>1</mn><mn>2</mn></msubsup>", "x₁²"],
    ["roots", "<msqrt><mn>2</mn></msqrt><mo>+</mo><msqrt><mi>a</mi><mo>+</mo><mi>b</mi></msqrt><mo>+</mo><mroot><mn>8</mn><mn>3</mn></mroot><mo>+</mo><mroot><mi>x</mi><mi>n</mi></mroot>", "√2+√(a+b)+∛8+ⁿ√x"],
    ["a sum", "<munderover><mo>∑</mo><mrow><mi>i</mi><mo>=</mo><mn>1</mn></mrow><mi>n</mi></munderover><msup><mi>i</mi><mn>2</mn></msup>", "∑(i=1…n) i²"],
    ["an integral", "<msubsup><mo>∫</mo><mn>0</mn><mn>1</mn></msubsup><mi>x</mi><mi>d</mi><mi>x</mi>", "∫(0…1) xdx"],
    ["a limit", "<munder><mi>lim</mi><mrow><mi>x</mi><mo>→</mo><mn>0</mn></mrow></munder><mi>f</mi><mo>\u2061</mo><mfenced><mi>x</mi><mi>y</mi></mfenced>", "lim(x→0) f(x,y)"],
    ["a function", "<mn>2</mn><mi>sin</mi><mo>\u2061</mo><mi>x</mi>", "2 sin x"],
    ["a matrix", "<mo>(</mo><mtable><mtr><mtd><mn>1</mn></mtd><mtd><mn>2</mn></mtd></mtr><mtr><mtd><mn>3</mn></mtd><mtd><mn>4</mn></mtd></mtr></mtable><mo>)</mo>", "(1, 2; 3, 4)"],
    ["a matrix without brackets", "<mtable><mtr><mtd><mn>1</mn></mtd><mtd><mn>2</mn></mtd></mtr></mtable>", "[1, 2]"],
    ["signs over letters", "<mover><mi>x</mi><mo>¯</mo></mover><mo>+</mo><mover><mi>v</mi><mo>→</mo></mover><mo>+</mo><msup><mi>f</mi><mo>′</mo></msup>", "x\u0304+v\u20d7+f′"],
    ["what is hidden", "<mi>a</mi><mphantom><mi>b</mi></mphantom><mo>\u2062</mo><mi>c</mi>", "ac"],
    ["isotopes", "<mmultiscripts><mi>C</mi><none/><none/><mprescripts/><mn>6</mn><mn>14</mn></mmultiscripts>", "¹⁴₆C"],
    ["words alone", "E = m", "E = m"],
  ])("writes %s from a web page", (_, inside, want) => expect(web(inside)).toBe(want.normalize("NFC")));

  it("takes the TeX or the text that is there already", () => {
    expect(web("<semantics><mfrac><mn>3</mn><mn>4</mn></mfrac><annotation encoding='application/x-tex'>\\frac{3}{4}</annotation></semantics>")).toBe("\\frac{3}{4}");
    expect(web("<mi>x</mi>", "alttext='{\\displaystyle x^2}'")).toBe("x^2");
    expect(web("<semantics><mfrac><mn>3</mn><mn>4</mn></mfrac><annotation encoding='StarMath 5.0'>3 over 4</annotation></semantics>")).toBe("3/4");
  });

  it.each([
    ["brackets", r("2") + box("d", box("e", r("a+b"))) + r("=c"), "2(a+b)=c"],
    ["other brackets", '<m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr><m:e><m:eqArr><m:e>' + r("1, x>0".replace(">", "&gt;")) + "</m:e><m:e>" + r("0") + "</m:e></m:eqArr></m:e></m:d>", "{1, x>0; 0"],
    ["functions", r("f") + box("d", box("e", r("x"))) + box("func", box("fName", r("sin")) + box("e", r("x"))), "f(x) sin x"],
    ["a sum", '<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr>' + box("sub", r("i=1")) + box("sup", r("n")) + box("e", box("sSup", box("e", r("i")) + box("sup", r("2")))) + "</m:nary>", "∑(i=1…n) i²"],
    ["an integral", box("nary", box("sub", r("0")) + box("sup", r("1")) + box("e", r("xdx"))), "∫(0…1) xdx"],
    ["an area", r("A=") + box("f", box("num", r("1")) + box("den", r("2"))) + box("d", box("e", r("a+b"))) + r("h"), "A=(1/2)(a+b)h"],
    ["a root", box("rad", box("deg", r("3")) + box("e", r("27"))) + r("=3"), "∛27=3"],
    ["a matrix", box("d", box("e", box("m", box("mr", box("e", r("1")) + box("e", r("2"))) + box("mr", box("e", r("3")) + box("e", r("4")))))), "(1, 2; 3, 4)"],
    ["both, and signs over letters", box("sSubSup", box("e", r("x")) + box("sub", r("1")) + box("sup", r("2"))) + r("+") + '<m:acc><m:accPr><m:chr m:val="̂"/></m:accPr><m:e>' + r("p") + "</m:e></m:acc>" + box("bar", box("e", r("y"))), "x₁²+p̂ȳ"],
  ])("writes %s from Word", (_, inside, want) => expect(word(inside)).toBe(want));
});
