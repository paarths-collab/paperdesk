// How a page looks with these settings: the reader's colours, letters and spacing, for a small sample of it.
import type { CSSProperties } from "react";
import type { Settings } from "../../lib/types";
import { clampSize, fontFor, pickLook, resolveMode, themeFor, VIEW_TONES } from "../../reader/appearance";

const FAMILIES: Record<string, string> = {
  spectral: '"Spectral", Georgia, serif', sourceserif: '"Source Serif 4", Georgia, serif', literata: '"Literata", Georgia, serif', fraunces: '"Fraunces", Georgia, serif',
  sans: '"Inter", system-ui, sans-serif', atkinson: '"Atkinson Hyperlegible Next Variable", system-ui, sans-serif', lexend: '"Lexend Variable", system-ui, sans-serif', dyslexic: '"OpenDyslexic", system-ui, sans-serif',
};
const LINES = { tight: 1.45, normal: 1.6, loose: 1.85 };
const PARAS = { tight: 0.5, normal: 1.1, loose: 1.8 };

export function sampleStyle(s: Settings): CSSProperties {
  const view = pickLook(s.look, window.innerWidth), mode = resolveMode(s.mode), page = themeFor(s, view, mode);
  const [, paper, ink] = VIEW_TONES[view][mode].find((t) => t[0] === page)!;
  return {
    "--paper": paper, "--print": ink, "--gap": `${PARAS[s.comfort.para]}em`,
    fontFamily: FAMILIES[fontFor(s, view)], fontSize: clampSize(s.size), lineHeight: LINES[s.leading],
    letterSpacing: s.comfort.letter ? `${s.comfort.letter}em` : undefined, wordSpacing: s.comfort.word ? `${s.comfort.word}em` : undefined,
  } as CSSProperties;
}
