// What was pasted or typed under Add → Paste and isn't saved yet. It stays until it is saved, cleared or the tab is
// closed: a look at another screen, a reload or signing in again don't throw it away.

export interface KeptPaste {
  title?: string;
  author?: string;
  link?: string;
  /** The link was filled in by the page, not typed. */
  auto?: boolean;
  /** What is in the box, as it was copied or as it was edited. */
  raw?: string;
}

const KEY = "paperdesk:paste";

export function keptPaste(): KeptPaste {
  try { return JSON.parse(sessionStorage.getItem(KEY) || "{}") as KeptPaste; } catch { return {}; }
}

export function keepPaste(change: KeptPaste): void {
  const next = { ...keptPaste(), ...change };
  // A link the page filled in by itself is not worth keeping on its own: it must not turn up beside a later text.
  if (!next.raw && !next.title && !next.author && (!next.link || next.auto)) return forgetPaste();
  try { sessionStorage.setItem(KEY, JSON.stringify(next)); } catch {
    // Too large to keep (pictures inside the text): the words matter most.
    try { sessionStorage.setItem(KEY, JSON.stringify({ ...next, raw: next.raw?.replace(/ src="data:[^"]*"/g, "") })); } catch { /* no room, or no storage at all */ }
  }
}

export function forgetPaste(): void {
  try { sessionStorage.removeItem(KEY); } catch { /* no storage, nothing kept */ }
}
