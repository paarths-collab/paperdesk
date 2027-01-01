import { inMinutes } from "../../lib/reading";
import type { OcrLang } from "../../lib/ocr/engine";

export const LANGS: readonly (readonly [OcrLang, string])[] = [["eng", "English"], ["hin", "Hindi"], ["eng+hin", "Both"]];
export const about = (seconds: number) => `about ${inMinutes(Math.max(1, Math.round(seconds / 60)))}`;
/** The language to begin with: the item's own, else what the letters of its title look like. */
export const langFor = (lang: string | undefined, title: string): OcrLang => (lang?.startsWith("hi") || /[\u0900-\u097F]/.test(title) ? "hin" : "eng");
