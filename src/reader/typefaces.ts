// The typefaces by the names settings use, and getting them ready before their words are drawn: a page doesn't
// start in one typeface and change to another, and the one you read with is kept for reading offline (the service
// worker keeps every typeface file that was fetched once).

/** Family names as in fonts.css. */
export const TYPEFACES: Record<string, string> = {
  spectral: "Spectral", sourceserif: "Source Serif 4 Variable", literata: "Literata Variable", fraunces: "Fraunces Variable", sans: "Inter Variable",
  atkinson: "Atkinson Hyperlegible Next Variable", lexend: "Lexend Variable", dyslexic: "OpenDyslexic",
};
/** Each as CSS asks for it, to show its name or a sample in its own letters. */
export const FONT_STACKS: Record<string, string> = Object.fromEntries(Object.entries(TYPEFACES).map(([id, family]) =>
  [id, `"${family}", ${["sans", "atkinson", "lexend", "dyslexic"].includes(id) ? "system-ui, sans-serif" : "Georgia, serif"}`]));
type Look = "pocket" | "studio";
/** What a look uses besides the text itself: titles, headings and small labels. */
const AROUND: Record<Look, string[]> = { pocket: ["Lora Variable"], studio: ["Lora Variable", "Fraunces Variable", "IBM Plex Mono"] };
const STYLES = ["400", "italic 400", "700"];
const asked = new Set<string>();

/**
 * Fetches a look's typefaces, each once: regular, italic and bold, only the files with a to z. `later` waits until
 * there is time (on an app screen, so that opening an item finds them ready).
 */
export function readyTypefaces(look: Look, font: string, later = false): void {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  if (later) {
    if (typeof requestIdleCallback === "function") requestIdleCallback(() => readyTypefaces(look, font), { timeout: 5000 });
    else setTimeout(() => readyTypefaces(look, font), 1500);
    return;
  }
  for (const family of [TYPEFACES[font], ...AROUND[look]]) {
    if (!family || asked.has(family)) continue;
    asked.add(family);
    // One that couldn't be fetched (offline) is asked for again the next time.
    for (const style of STYLES) document.fonts.load(`${style} 16px "${family}"`, "a").catch(() => { asked.delete(family); });
  }
}

/** On starting at an item: boot.js has put the look and typeface on <html> by now. */
export function startTypefaces(): void {
  const { look, font = "" } = document.documentElement.dataset;
  if (look === "pocket" || look === "studio") readyTypefaces(look, font);
}
