// From a press on "Add to library" (or a file the person downloaded) to an item: the bytes are checked, then
// read like any other file, with where it came from and its rights kept on the item.
import { AskError } from "../../lib/feeds/server";
import { authFrom } from "../../lib/opds/client";
import { downloadFile, fileKind, WRONG, type Progress } from "../../lib/opds/download";
import type { Entry, Get } from "../../lib/opds/parse";
import { findBySource, importFile, keep, saveDoc } from "../deps";
import { draftOf, keepFile, newDocOf, sortingOf } from "../draft-logic";

export interface From { name: string; page: string; rights: string }
export interface Saved { id: string; already: boolean }

const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);

export async function addBook(file: File, from: From, signal?: AbortSignal, onStep?: (text: string) => void): Promise<Saved> {
  const made = await importFile(file, (p) => onStep?.(p.text), { signal });
  const known = await findBySource(made.sourceKey);
  if (known) return { id: known.id, already: true };
  const draft = draftOf(made, file);
  const doc = newDocOf(draft, sortingOf(draft));
  const line = [`From ${from.name}.`, from.rights].filter(Boolean).join(" ");
  const saved = await saveDoc({ ...doc, url: from.page, siteName: from.name, summary: doc.summary || line });
  if (made.keepOriginal) await keepFile(saved.id, file);
  await keep(saved.id, "source", "", { name: from.name, page: from.page, rights: from.rights });
  return { id: saved.id, already: false };
}

export async function fetchBook(entry: Entry, get: Get, from: From, { signal, onProgress, onStep }: { signal: AbortSignal; onProgress: (p: Progress) => void; onStep: (text: string) => void }): Promise<Saved> {
  const { bytes } = await downloadFile(get.href, { signal, onProgress, auth: authFrom(get.href, entry.at ?? entry.href) });
  const kind = fileKind(bytes);
  if (kind === "page" || kind === "other") throw new AskError(kind, WRONG[kind]);
  const ending = kind === "pdf" ? "pdf" : "epub";
  const name = [safe(entry.title) || "Book", safe(entry.authors[0] ?? "")].filter(Boolean).join(" - ");
  const file = new File([bytes], `${name}.${ending}`, { type: kind === "pdf" ? "application/pdf" : "application/epub+zip" });
  return addBook(file, from, signal, onStep);
}
