// A last-resort copy of note text that could not be saved to the database (disk full, storage
// blocked, the tab closing mid-save). It lives in this browser's localStorage, one entry per note,
// and is offered back the next time that note opens. It is thrown away once its words are stored.

export interface UnsavedNote { doc: unknown; text: string; quotes: string[]; at: number; /** The item whose notepad it is. */ docId?: string }

const PREFIX = "reader:unsaved-note:";

/** Keep a copy. Returns false when even localStorage refuses it. */
export function keepUnsaved(id: string, note: Omit<UnsavedNote, "at">): boolean {
  try {
    localStorage.setItem(PREFIX + id, JSON.stringify({ doc: note.doc, text: note.text, quotes: note.quotes, docId: note.docId, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

/** The kept copy for this note, however old. A broken one is removed. */
export function readUnsaved(id: string): UnsavedNote | null {
  try {
    const raw = localStorage.getItem(PREFIX + id);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<UnsavedNote>;
    if (!v || typeof v.text !== "string" || typeof v.at !== "number" || !v.doc || typeof v.doc !== "object") { forgetUnsaved(id); return null; }
    return { doc: v.doc, text: v.text, quotes: Array.isArray(v.quotes) ? v.quotes.filter((q): q is string => typeof q === "string") : [], at: v.at, docId: typeof v.docId === "string" ? v.docId : "" };
  } catch {
    return null;
  }
}

/** The notes that have a kept copy. */
export function keptIds(): string[] {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length));
  } catch {
    return [];
  }
}

/**
 * The kept copy for this note, if it is newer than what the database holds. An older one is removed when the
 * stored text has its words; else it stays, and rescueUnsaved (noteAdd.ts) makes a note of it.
 */
export function unsavedFor(id: string, savedAt: number, storedText?: string): UnsavedNote | null {
  const v = readUnsaved(id);
  if (!v || v.at > savedAt) return v;
  if (storedText === undefined || storedText.includes(v.text.trim())) forgetUnsaved(id);
  return null;
}

/**
 * After a save: removes the copy whose words are in what was stored. That is the same document, or one typed
 * after a copy this editor made (`since`: when it opened, or the time of the copy it started from).
 */
export function forgetStored(id: string, stored: { doc: unknown; at: number }, since: number): void {
  const v = readUnsaved(id);
  if (v && ((v.at >= since && v.at <= stored.at) || JSON.stringify(v.doc) === JSON.stringify(stored.doc))) forgetUnsaved(id);
}

export function forgetUnsaved(id: string): void {
  try { localStorage.removeItem(PREFIX + id); } catch { /* nothing to do */ }
}
