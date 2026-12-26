// Pictures that stayed in the original file (lib/import/pictures.ts says which, and why). The page already has their
// place and size. Here they are read from the file on this device when they come near the window, and let go when they
// are far away again, so a book with hundreds of them stays light. Only attributes change, never the text: highlights
// are counted in it.
import { useEffect } from "react";
import { useSyncStatus } from "../lib/autoSync";
import { getFile } from "../lib/study";
import type { Doc } from "../lib/types";
import type { KitApi } from "./kit";
import "./assets.css";
import "./text.css";

/** How far from the window a picture is made ready, in pixels: about two screens. */
const NEAR = 1600;

/** Holds a picture's place until it is read: nothing to see, but the right size. */
const blank = (p: HTMLImageElement) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${p.getAttribute("width") || 300}" height="${p.getAttribute("height") || 200}"/>`)}`;

/** Shows the pictures out of this file while they are near the window. Returns what takes them away again. */
function show(pictures: HTMLImageElement[], file: Blob): () => void {
  const near = new Set<HTMLImageElement>(), shown = new Map<HTMLImageElement, string>();
  let stopped = false, busy: Promise<unknown> = Promise.resolve(), open: Promise<(name: string) => Promise<Blob>> | undefined;
  const reader = () => (open ??= (async () => {
    const [{ openZip }, { typeOf }] = await Promise.all([import("../lib/import/zip"), import("../lib/import/pictures")]), zip = await openZip(file);
    return async (name: string) => { const b = await zip.bytes(name); return new Blob([b], { type: typeOf(b) }); };
  })());
  const come = async (p: HTMLImageElement) => {
    if (stopped || !near.has(p) || shown.has(p)) return;
    const url = URL.createObjectURL(await (await reader())(p.dataset.asset!));
    if (stopped || !near.has(p)) return URL.revokeObjectURL(url);
    shown.set(p, url);
    p.src = url;
  };
  const go = (p: HTMLImageElement) => {
    near.delete(p);
    const url = shown.get(p);
    if (!url) return;
    p.src = blank(p);
    shown.delete(p);
    URL.revokeObjectURL(url);
  };
  // One after the other: they come out of one archive, and a phone has little memory. One that can't be read keeps its blank place.
  const ask = (p: HTMLImageElement) => { near.add(p); busy = busy.then(() => come(p)).catch(() => {}); };
  pictures.forEach((p) => { p.src = blank(p); });
  const watch = typeof IntersectionObserver === "function" ? new IntersectionObserver((list) => { for (const e of list) (e.isIntersecting ? ask : go)(e.target as HTMLImageElement); }, { rootMargin: `${NEAR}px 0px` }) : null;
  pictures.forEach((p) => (watch ? watch.observe(p) : ask(p)));
  return () => {
    stopped = true;
    watch?.disconnect();
    shown.forEach((url) => URL.revokeObjectURL(url));
    pictures.forEach((p) => p.removeAttribute("src"));
  };
}

/** The file isn't here: says so where a picture would be, with its description. Written by assets.css, so it isn't part of the text. */
function explain(pictures: HTMLImageElement[], synced: boolean): () => void {
  const where = synced ? "in the original file on your other device." : "in the original file, which isn’t on this device.", how = ` To see the pictures here, upload the same file ${synced ? "on this device too" : "again"}.`;
  // Small ones in the middle of a sentence show their description, as browsers do by themselves.
  const alone = (box: Element) => ![...box.childNodes].some((n) => n.nodeType === 3 && /\S/.test(n.nodeValue || ""));
  const boxes = [...new Set(pictures.map((p) => p.parentElement!).filter(alone))];
  boxes.forEach((box, i) => {
    const mine = pictures.filter((p) => p.parentElement === box), said = mine.map((p) => p.alt.trim()).filter(Boolean).join("\n");
    box.setAttribute("data-away", `${said ? said + "\n" : ""}${mine.length > 1 ? `These ${mine.length} pictures are` : "This picture is"} ${where}${i ? "" : how}`);
  });
  return () => boxes.forEach((box) => box.removeAttribute("data-away"));
}

/** Fills the item on the page with the pictures that are still in its file. */
export function usePictures(engine: KitApi | null, doc: Doc | null): void {
  const { enabled: synced } = useSyncStatus(), id = doc?.id;
  useEffect(() => {
    const pictures = engine ? [...engine.root.querySelectorAll<HTMLImageElement>('img[data-asset]:not([src]):not([data-asset^="letter:"])')] : [];
    if (!pictures.length || !id) return;
    let live = true, end = () => {};
    getFile(id).catch(() => undefined).then((file) => { if (live) end = file ? show(pictures, file.blob) : explain(pictures, synced); });
    return () => { live = false; end(); };
  }, [engine, id, synced]);
}
