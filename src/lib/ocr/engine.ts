// Reading a picture of a page on this device with tesseract.js. Its files come from our own site (scripts/engines.mjs)
// and are fetched when first needed. Nothing is sent anywhere.
import type { OcrBlock } from "./reflow";

export type OcrLang = "eng" | "hin" | "eng+hin";
export interface Engine { read(picture: HTMLCanvasElement): Promise<OcrBlock[]>; stop(): Promise<void> }

/** Hindi as the engine writes it has stray joiners, a space before the danda and "|" in its place. */
export function cleanHindi(word: string): string {
  if (!/[\u0900-\u097F]/.test(word)) return word;
  return word.replace(/\u094D\u200D\u094D/g, "\u094D").replace(/\u094D{2,}/g, "\u094D").replace(/\|/g, "।").replace(/\s+।/g, "।").normalize("NFC");
}

const WAIT = 90_000;

export async function openEngine(lang: OcrLang): Promise<Engine> {
  const { default: Tesseract } = await import("tesseract.js");
  // A missing or blocked file never rejects createWorker's promise: it is raced against its errors and a clock.
  let fail: (e: Error) => void = () => {};
  const failed = new Promise<never>((_, reject) => { fail = reject; });
  failed.catch(() => {});
  const timer = setTimeout(() => fail(new Error("The reading engine didn’t start.")), WAIT);
  try {
    const worker = await Promise.race([failed, Tesseract.createWorker(lang, 1, {
      workerPath: "/ocr/worker.min.js", corePath: "/ocr", langPath: "/ocr/lang", workerBlobURL: false,
      errorHandler: (e: unknown) => fail(new Error(String((e as Error)?.message ?? e))),
    })]);
    // Page layout found by itself (columns stay apart), and a threshold that copes with uneven light.
    await worker.setParameters({ tessedit_pageseg_mode: "3" as never, thresholding_method: "2", user_defined_dpi: "300" } as never);
    return {
      async read(picture) {
        const { data } = await worker.recognize(picture, { rotateAuto: true }, { text: false, blocks: true });
        return (data.blocks ?? []).map((b) => ({
          box: [b.bbox.x0, b.bbox.y0, b.bbox.x1, b.bbox.y1],
          paragraphs: b.paragraphs.map((p) => ({
            lines: p.lines.map((l) => ({
              box: [l.bbox.x0, l.bbox.y0, l.bbox.x1, l.bbox.y1],
              words: l.words.map((w) => ({ t: cleanHindi(w.text), c: Math.round(w.confidence), box: [w.bbox.x0, w.bbox.y0, w.bbox.x1, w.bbox.y1] })).filter((w) => w.t),
            })),
          })),
        }));
      },
      stop: async () => { await worker.terminate(); },
    };
  } finally {
    clearTimeout(timer);
  }
}
