// Letters that arrived at the person's own address, and who may send. The first letter of a new sender waits until
// the person lets the sender in or blocks it; what they decide is kept with the library, so every device knows.
import { findBySource, saveDoc } from "../repo";
import { getKept, keep, listKept, removeKept } from "../study";
import { classify } from "../extract/classify";
import type { Doc, Kept } from "../types";
import type { TakeIn } from "../inbox";
import type { Letter, Unsubscribe } from "./letter";

export interface Sender {
  state: "in" | "blocked";
  name: string;
  address: string;
  folder: string;
  tags: string[];
  /** Load this sender's pictures without asking again. */
  pictures: boolean;
  unsubscribe: Unsubscribe | null;
  /** Its letters could be checked when it was let in. */
  checked?: boolean;
}
type NewDoc = Parameters<typeof saveDoc>[0] & { id: string };
export interface Waiting {
  doc: NewDoc;
  sender: string;
  name: string;
  address: string;
  unsubscribe: Unsubscribe | null;
  gmail: Letter["gmail"];
  /** The mail service could check that it really comes from that domain. */
  checked: boolean;
}
export interface Arrived { sender: string; unsubscribe: Unsubscribe | null; checked: boolean; show?: boolean }

const SENDER = "mail-sender", WAITING = "mail-waiting";

export const getSender = async (sender: string): Promise<Sender | undefined> => (await getKept<Sender>("", SENDER, sender))?.data;
const rows = async <T,>(kind: string): Promise<(Omit<Kept, "data"> & { data: T })[]> => (await listKept("", kind)) as (Omit<Kept, "data"> & { data: T })[];
export const allSenders = async (): Promise<(Sender & { key: string })[]> => (await rows<Sender>(SENDER)).map((k) => ({ ...k.data, key: k.key })).sort((a, b) => a.name.localeCompare(b.name));
export const waitingLettersHere = async (): Promise<(Waiting & { row: string })[]> => (await rows<Waiting>(WAITING)).sort((a, b) => a.created - b.created).map((k) => ({ ...k.data, row: k.id }));

export function docOf(letter: Letter, id: string): NewDoc {
  const r = letter.result;
  let sorted = { genre: "General", tags: [] as string[], summary: "" };
  try { sorted = classify({ title: r.title, text: r.text.slice(0, 80_000) }); } catch { /* unsorted */ }
  return {
    id, kind: "article", title: r.title, author: r.author, siteName: r.siteName, url: r.url, sourceKey: letter.key, html: r.html, text: r.text, words: r.words, leadImage: "",
    published: r.published, summary: sorted.summary, genre: sorted.genre, tags: sorted.tags, userSet: {}, previewOnly: false, extractor: "mail", lang: r.lang,
  };
}

async function file(doc: NewDoc, sender: Sender | undefined, arrived: Arrived): Promise<Doc> {
  const saved = await saveDoc({ ...doc, ...(sender && { folderId: sender.folder, tags: [...new Set([...doc.tags, ...sender.tags])] }) });
  await keep(saved.id, "letter", "", arrived);
  return saved;
}

/** One letter from the server's letter box. Its ids come from the letter's, so two devices make the same rows. */
export const takeLetter: TakeIn = async (envelope, bytes) => {
  const { readLetter } = await import("./letter");
  const letter = await readLetter(bytes), checked = envelope.meta.checked === true && letter.sure;
  const known = await getSender(letter.sender);
  if (known?.state === "blocked" || (await findBySource(letter.key))) return;
  const doc = docOf(letter, `mail-${envelope.id}`);
  // A sender whose letters could be checked, and this one can't, waits again: anyone can write its name on a letter.
  if (known?.state === "in" && (!known.checked || checked)) await file(doc, known, { sender: letter.sender, unsubscribe: letter.unsubscribe, checked });
  else await keep("", WAITING, envelope.id, { doc, sender: letter.sender, name: letter.name, address: letter.address, unsubscribe: letter.unsubscribe, gmail: letter.gmail, checked } satisfies Waiting);
};

async function decide(key: string, patch: Partial<Sender> & Pick<Sender, "state">): Promise<Sender> {
  const old = await getSender(key);
  const next: Sender = { name: key.replace(/^\w+:/, ""), address: "", folder: "", tags: [], pictures: false, unsubscribe: null, ...old, ...patch };
  await keep("", SENDER, key, next);
  return next;
}

async function fileWaiting(w: Waiting & { row: string }, sender: Sender | undefined): Promise<Doc> {
  const doc = await file(w.doc, sender, { sender: w.sender, unsubscribe: w.unsubscribe, checked: w.checked });
  await removeKept(w.row);
  return doc;
}

/** Lets a sender in: what waits from it joins the library. Once any of its letters could be checked, the sender
 *  counts as one that can be, and the letters that couldn't stay waiting, to be decided one by one. */
export async function letIn(key: string, choice: { folder?: string; tags?: string[] } = {}): Promise<Doc[]> {
  const waiting = (await waitingLettersHere()).filter((w) => w.sender === key);
  const checked = !!(await getSender(key))?.checked || waiting.some((w) => w.checked);
  const good = waiting.filter((w) => !checked || w.checked);
  const sender = await decide(key, { state: "in", checked, ...(good[0] && { name: good[0].name, address: good[0].address, unsubscribe: good.at(-1)!.unsubscribe }), ...choice });
  const out: Doc[] = [];
  for (const w of good) out.push(await fileWaiting(w, sender));
  return out;
}

/** One waiting letter into the library. What was decided about its sender stays as it is. */
export async function addLetter(row: string): Promise<void> {
  const w = (await waitingLettersHere()).find((x) => x.row === row);
  if (w) await fileWaiting(w, await getSender(w.sender));
}
/** Drops one waiting letter. Returns what brings it back. */
export async function dropWaiting(row: string): Promise<() => Promise<void>> {
  const found = (await waitingLettersHere()).find((x) => x.row === row);
  if (!found) return async () => {};
  const { row: _, ...w } = found;
  await removeKept(row);
  return () => keepWaiting(w);
}
const keepWaiting = async (w: Waiting): Promise<void> => { await keep("", WAITING, w.doc.id.replace(/^mail-/, ""), w); };

/** Stops a sender here. Its waiting letters go; what is in the library stays. Returns what undoes it. */
export async function block(key: string): Promise<() => Promise<void>> {
  const before = await getSender(key), waiting = (await waitingLettersHere()).filter((w) => w.sender === key);
  await decide(key, { state: "blocked", ...(waiting[0] && { name: waiting[0].name, address: waiting[0].address }) });
  for (const w of waiting) await removeKept(w.row);
  return async () => {
    for (const { row: _, ...w } of waiting) await keepWaiting(w);
    if (before) await decide(key, before);
    else await forget(key);
  };
}
/** Forgets a decision: the sender is new again. */
export async function forget(key: string): Promise<void> {
  const row = await getKept("", SENDER, key);
  if (row) await removeKept(row.id);
}
export const sortFrom = (key: string, folder: string, tags: string[]): Promise<Sender> => decide(key, { state: "in", folder, tags });
export const alwaysPictures = async (key: string): Promise<void> => { if ((await getSender(key))?.state === "in") await decide(key, { state: "in", pictures: true }); };
