// The file an item was made from, when it is still on this device: a PDF opens in a new tab, anything else is saved.
// The type is the app's own, never the one stored with the file: that one came from outside, and a file that called
// itself a web page would run as part of the app.
import type { LocalFile } from "./types";

/** How long the address of a file stays good: a new tab may still be reading from it, or be loaded again. */
const KEPT = 10 * 60_000;

export function openOriginal(file: Pick<LocalFile, "blob" | "name">, pdf: boolean): void {
  const url = URL.createObjectURL(new Blob([file.blob], { type: pdf ? "application/pdf" : "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  if (pdf) a.target = "_blank";
  else a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), KEPT);
}
