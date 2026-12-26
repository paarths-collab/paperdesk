// How a page looks with these settings: the reader's colours, letters and spacing, for a small sample of it.
import type { CSSProperties } from "react";
import type { Settings } from "../../lib/types";
import { deviceWidth } from "../../reader/layouts";
import { clampSize, fontFor, pickLook, resolveMode, themeFor, VIEW_TONES } from "../../reader/appearance";
import { FONT_STACKS } from "../../reader/typefaces";

const LINES = { tight: 1.45, normal: 1.6, loose: 1.85 };
const PARAS = { tight: 0.5, normal: 1.1, loose: 1.8 };

export function sampleStyle(s: Settings): CSSProperties {
  const view = pickLook(s.look, deviceWidth()), mode = resolveMode(s.mode), page = themeFor(s, view, mode);
  const [, paper, ink] = VIEW_TONES[view][mode].find((t) => t[0] === page)!;
  return {
    "--paper": paper, "--print": ink, "--gap": `${PARAS[s.comfort.para]}em`,
    fontFamily: FONT_STACKS[fontFor(s, view)], fontSize: clampSize(s.size), lineHeight: LINES[s.leading],
    letterSpacing: s.comfort.letter ? `${s.comfort.letter}em` : undefined, wordSpacing: s.comfort.word ? `${s.comfort.word}em` : undefined,
  } as CSSProperties;
}
