// Fonts that show signs in the place of letters: in Symbol a "b" is a β. Word stores such signs with the font's own
// codes, which mean nothing without the font, so they are turned into the real signs here.

/** Sixteen signs to a row, from the code 0x20 on. A space is a code without a sign (the first one is the space itself). */
const rows = (text: string) => [...text.replace(/\n/g, "")];

const SYMBOL = rows(`
 !∀#∃%&∋()∗+,−./
0123456789:;<=>?
≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟ
ΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_
‾αβχδεφγηιϕκλμνο
πθρστυϖωξψζ{|}∼ 
                
                
€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓
°±″≥×∝∂•÷≠≡≈…⏐⎯↵
ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉
∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓
◊⟨®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪
 ⟩∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭ `);

// The common ones, each as a plain sign that most fonts have. Boxes to tick are ☐, because □ stands for a sign nobody knows.
const WINGDINGS = rows(`
 ✏✂✁    ☎✆✉     
      ⌛       ✇✍
✍✌👌👍👎☜☞☝☟✋☺😐☹💣☠⚐
⚑✈☼💧❄✝✞✝✠✡☪☯ॐ☸♈♉
♊♋♌♍♎♏♐♑♒♓&&●❍■☐
☐❑❒◆◆◆❖◆⌧⍓⌘❀✿❝❞ 
⓪①②③④⑤⑥⑦⑧⑨⑩⓿❶❷❸❹
❺❻❼❽❾❿        ·•
▪○○○◉◎○▪☐ ✦★✶✴✹✵
 ⌖   ✪✰🕐🕑🕒🕓🕔🕕🕖🕗🕘
🕙🕚🕛             
     ⌫⌦◀➢▲▼ ➲  ←
→↑↓↖↗↙↘←➔↑↓↖↗↙↘⇦
⇨⇧⇩⇔⇳⇖⇗⇙⇘▭▫✗✓☒☑ `);

const few = (signs: Record<number, string>) => Array.from({ length: 224 }, (_, i) => signs[i + 0x20] ?? " ");
const FONTS: Record<string, string[]> = {
  symbol: SYMBOL,
  wingdings: WINGDINGS,
  "wingdings 2": few({ 0x4f: "✗", 0x50: "✓", 0x51: "☒", 0x52: "☑", 0x53: "☒", 0x54: "☒", 0x97: "•", 0x98: "●", 0x99: "○", 0xa2: "■", 0xa3: "☐" }),
  webdings: few({ 0x33: "◀", 0x34: "▶", 0x35: "▲", 0x36: "▼", 0x61: "✓", 0x63: "☐", 0x67: "■", 0x6e: "●", 0x72: "✗" }),
};

/** For a regular expression: the names of such fonts. */
export const SIGN_FONTS = "(?:Symbol|Wingdings|Webdings)";
/** What is shown for a sign nobody knows. */
export const UNKNOWN = "□";

/** The words of a run in this font. In ordinary fonts only the codes of sign fonts (U+F000 to U+F0FF) mean nothing. */
export function signs(text: string, font: string): { text: string; unknown: number } {
  const table = FONTS[font.toLowerCase()], ours = !!table || new RegExp(`^${SIGN_FONTS}`, "i").test(font);
  let unknown = 0;
  const out = [...text].map((c) => {
    const code = c.codePointAt(0)!, own = code >= 0xf000 && code <= 0xf0ff;
    // A letter the font doesn't have, such as a real arrow, is shown in another one: it is right already.
    if (!own && (!ours || code > 0xff || /\s/.test(c))) return c;
    const at = (code & 0xff) - 0x20, sign = table?.[at];
    if (!at) return " ";
    if (sign && sign !== " ") return sign;
    unknown++;
    return UNKNOWN;
  });
  return { text: out.join(""), unknown };
}
