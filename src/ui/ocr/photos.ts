// Photos of a paper book's pages, kept on this device and read like scanned pages.
import { getMeta, putMeta, putPhoto } from "../../lib/ocr/store";

/** Puts more pictures after those already there. Gives their page numbers. */
export async function addPhotos(docId: string, files: Blob[]): Promise<number[]> {
  if (!files.length) return [];
  const meta = (await getMeta(docId)) ?? { pages: 0, lang: "eng" as const, scans: [], wanted: [], read: [] };
  const added = files.map((_, i) => meta.pages + i + 1);
  for (let i = 0; i < files.length; i++) await putPhoto(docId, added[i], files[i]);
  await putMeta(docId, { ...meta, pages: meta.pages + files.length, scans: [...meta.scans, ...added] });
  return added;
}
