// The colours of everything that is marked in the text: the person's highlights, and what the ways to read draw.
// (The lines under notes, search results and what is read aloud are in kit.js, bold beginnings in modes/modes.css.)
//
// For every element of the page, a browser goes through all ::highlight() rules once for each kind of mark. With the
// rules of all nine page colours there, any change of how the page looks took a tenth of a second on a computer and
// half a second on a phone. So the page only holds the rules of the page colour in use, and none of them asks which
// colour that is, because looking for it is the slowest part.
// Plain values, not variables: ::highlight() does not read custom properties in every browser.
import { HL_COLORS, HL_PAGES, hlTone } from "../lib/palette";

interface Aid {
  /** What is being read, and what the finger is on: grey, so that it is never taken for one of the person's own highlights. */
  guide: string;
  finger: string;
  /** Text that steps back (about 3.2:1), and the same for people who asked for stronger contrast. */
  dim: string;
  strong: string;
  /** The person's own highlights step back with their words: the page colour at 60% over them. */
  veil: string;
}
const dark = { guide: "rgba(236,238,240,.16)", finger: "rgba(236,238,240,.24)" };
const AIDS: Record<string, Aid> = {
  white: { guide: "rgba(26,27,25,.1)", finger: "rgba(26,27,25,.17)", dim: "#8f908f", strong: "#6b675e", veil: "rgba(255,255,255,.6)" },
  paper: { guide: "rgba(26,27,25,.1)", finger: "rgba(26,27,25,.17)", dim: "#8a8a88", strong: "#6b675e", veil: "rgba(247,247,245,.6)" },
  cream: { guide: "rgba(51,40,15,.12)", finger: "rgba(51,40,15,.19)", dim: "#8e887a", strong: "#6b675e", veil: "rgba(250,244,228,.6)" },
  amber: { guide: "rgba(51,40,15,.12)", finger: "rgba(51,40,15,.19)", dim: "#8c8068", strong: "#6b675e", veil: "rgba(244,232,208,.6)" },
  gray: { ...dark, dim: "#8a8d93", strong: "#abacb0", veil: "rgba(59,62,71,.6)" },
  black: { ...dark, dim: "#636461", strong: "#868789", veil: "rgba(14,15,14,.6)" },
  night: { ...dark, dim: "#656764", strong: "#868789", veil: "rgba(19,21,20,.6)" },
  dusk: { ...dark, dim: "#6a6c78", strong: "#868789", veil: "rgba(27,29,43,.6)" },
  ember: { guide: "rgba(233,201,151,.16)", finger: "rgba(233,201,151,.24)", dim: "#756348", strong: "#907d64", veil: "rgba(26,18,10,.6)" },
};

/** `strong`: stronger contrast was asked for. `hidden`: "Hide on the page", a clean text to read while the list still has all highlights. */
export function markRules(theme: string, { strong = false, hidden = false } = {}): string {
  const page = theme in HL_PAGES ? theme : "paper", aid = AIDS[page];
  const rule = (name: string, look: string) => `::highlight(kit-${name}){${look}}`;
  const own = hidden
    ? ["note", "innotes", "meaning"].map((name) => rule(name, "text-decoration-line:none"))
    : HL_COLORS.map(({ id }) => rule(id, `background-color:${hlTone(page, id).fill}`));
  // The aids are for the screen: on paper everything is printed as it was written.
  const aids = [
    rule("guide", `background-color:${aid.guide}`), rule("finger", `background-color:${aid.finger}`),
    rule("dim", `color:${strong ? aid.strong : aid.dim}`), rule("veil", `background-color:${aid.veil}`),
  ];
  return `${own.join("\n")}\n@media screen{\n${aids.join("\n")}\n}`;
}

/** Keeps those rules in the page, also when the page colour, the contrast or "Hide on the page" changes. Returns how to end it. */
export function keepMarkRules(doc: Document): () => void {
  const html = doc.documentElement, style = doc.createElement("style");
  style.dataset.kit = "marks";
  const write = () => {
    const css = markRules(html.dataset.theme || "", { strong: html.dataset.contrast === "strong", hidden: html.dataset.marks === "off" });
    if (style.textContent !== css) style.textContent = css;
  };
  write();
  doc.head.append(style);
  const watch = new MutationObserver(write);
  watch.observe(html, { attributes: true, attributeFilter: ["data-theme", "data-contrast", "data-marks"] });
  return () => { watch.disconnect(); style.remove(); };
}
