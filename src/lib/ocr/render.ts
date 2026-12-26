// A page of a PDF, or a photo, as the picture the engine reads.

/** Enough for print, and no more than a phone can hold. */
const PIXELS = 5_000_000;

export function canvasOf(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  return c;
}
/** Gives a canvas's memory back at once. */
export const release = (c: HTMLCanvasElement) => { c.width = c.height = 0; };

/** The dots to the inch a scan is read at: its own, kept between 200 and 300. */
export const readingDpi = (dpi: number) => Math.min(300, Math.max(200, dpi || 250));

export async function renderPage(page: import("pdfjs-dist").PDFPageProxy, dpi: number): Promise<HTMLCanvasElement> {
  const one = page.getViewport({ scale: 1 });
  const scale = Math.min(readingDpi(dpi) / 72, Math.sqrt(PIXELS / (one.width * one.height)));
  const viewport = page.getViewport({ scale }), canvas = canvasOf(viewport.width, viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvas;
}

/** A photo, turned the way the camera meant it, no larger than is needed. */
export async function renderPhoto(photo: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(photo, { imageOrientation: "from-image" });
  const scale = Math.min(1, 2600 / Math.max(bitmap.width, bitmap.height));
  const canvas = canvasOf(bitmap.width * scale, bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

/** Nothing but white. */
export function isBlank(canvas: HTMLCanvasElement): boolean {
  const small = canvasOf(100, 140), g = small.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(canvas, 0, 0, small.width, small.height);
  const px = g.getImageData(0, 0, small.width, small.height).data;
  release(small);
  for (let i = 0; i < px.length; i += 4) if (px[i] < 245 || px[i + 1] < 245 || px[i + 2] < 245) return false;
  return true;
}
