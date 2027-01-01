// Writing into a stored note where no editor has it open: a quote, a clip, a highlight, "Send to note…", and words
// that were kept aside because they couldn't be saved. What is written to one note takes its turn, so two writers
// never start from the same old version. The queue is the module's: a notepad that is made anew (a phone turned on
// its side) waits for what the old one is still storing.
import type { Note } from "./types";
import { noteRow, saveNote } from "./repo";
import { noteTitle } from "./notesAutosave";
import { addBlocks, docToText, isEmptyDoc, type PMNode } from "./notesMarkdown";
import { forgetUnsaved, keptIds, readUnsaved, unsavedFor } from "./unsavedNotes";

const queues = new Map<string, Promise<unknown>>();

export function inTurn<T>(key: string, job: () => Promise<T>): Promise<T> {
  const done = (queues.get(key) ?? Promise.resolve()).then(job);
  queues.set(key, done.catch(() => { /* whoever asked is told */ }));
  return done;
}

/**
 * Puts blocks at the end of a note and stores it. Words kept aside for that note come first: the note would be
 * newer than their copy once it is saved. `draft` says what the note is called and which highlights it quotes.
 */
export function addToNote(key: string, base: () => Promise<Note | undefined>, nodes: PMNode[], draft: (n: Note, next: PMNode, text: string) => { title: string; quotes: string[] }): Promise<Note | undefined> {
  return inTurn(key, async () => {
    const n = await base();
    if (!n) return undefined;
    const kept = unsavedFor(n.id, n.updatedAt, n.text);
    const next = addBlocks(kept?.doc ?? n.doc, nodes), text = docToText(next);
    const saved = await saveNote({ id: n.id, docId: n.docId, doc: next, text, ...draft(n, next, text) }, { expectedDoc: n.doc });
    if (kept) forgetUnsaved(n.id);
    return saved;
  });
}

/**
 * Stores a kept copy where it belongs: into its note, as a new note when it never got a row (a tab closed at once, a
 * full storage), and beside its note when that was written on since without these words.
 */
async function rescue(id: string): Promise<void> {
  const kept = readUnsaved(id);
  if (!kept) return;
  const row = await noteRow(id);
  if (row?.deleted) return; // A note in Trash stays there.
  const newer = !!row && kept.at > row.updatedAt, aside = !!row && !newer;
  if (aside ? !row.text.includes(kept.text.trim()) : newer || !isEmptyDoc(kept.doc)) {
    const title = noteTitle(kept.text, row?.title ?? "");
    await saveNote({
      id: aside ? crypto.randomUUID() : id, title: aside ? `Recovered: ${title || row.title || "Untitled note"}` : title, doc: kept.doc, text: kept.text, quotes: kept.quotes,
      docId: aside ? "" : row?.docId || kept.docId || /^notepad:([^:]+)/.exec(id)?.[1] || "",
    }, newer ? { expectedDoc: row.doc } : { empty: false });
  }
  forgetUnsaved(id);
}

/** Goes through the words kept aside in this browser. What can't be stored now stays for the next time. */
export function rescueUnsaved(): Promise<void> {
  return inTurn("rescue", async () => {
    for (const id of keptIds()) await rescue(id).catch((e) => console.error("Paperdesk: kept words couldn't be stored yet", e));
  });
}
