// Autosave for the note editor, kept apart from React and the editor so it can be tested with fake timers.
// change() remembers the newest content and saves it a little after typing stops; flush() saves it now.
// Saves run one after another, so an older save can never land on top of a newer one. A failed save keeps
// the content and tries again, a few times. When the retries run out the status becomes "failed" (the
// content is still held; the next change or an explicit flush() tries once more).

import { titleFromText } from "./notesMarkdown";

/** A note is called after its first line. A recovered copy keeps saying so while that line is the other note's. */
export function noteTitle(text: string, before: string): string {
  const title = titleFromText(text);
  return before === `Recovered: ${title}` ? before : title;
}

export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error" | "failed";

export interface Autosave<T> {
  /** New content: saved after `delay` ms without another change. */
  change(value: T): void;
  /** Save what is waiting now (blur, tab hidden, leaving the note). Resolves when it is stored. */
  flush(): Promise<void>;
  /** Something is still waiting to be saved or is being saved. */
  busy(): boolean;
  /** The content that is not stored yet (waiting, or failed), if any. */
  unsaved(): T | undefined;
  /** Stop the timers (after a last flush). */
  dispose(): void;
}

const RETRY_MS = 5000;
const MAX_RETRIES = 6;

export function createAutosave<T>(opts: { save: (value: T) => Promise<unknown>; delay?: number; onStatus?: (s: SaveStatus) => void }): Autosave<T> {
  const delay = opts.delay ?? 800;
  let value: T | undefined;
  let dirty = false;
  let running = 0;
  let retries = 0;
  let revision = 0;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let chain: Promise<void> = Promise.resolve();
  const status = (s: SaveStatus) => { try { opts.onStatus?.(s); } catch { /* the indicator only */ } };
  const stop = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };

  function flush(): Promise<void> {
    stop();
    if (!dirty) return chain;
    dirty = false;
    const v = value as T;
    const savingRevision = revision;
    running++;
    status("saving");
    chain = chain.then(() => opts.save(v)).then(
      () => {
        running--;
        retries = 0;
        if (!dirty && !running) status("saved");
      },
      (e) => {
        running--;
        console.error("Paperdesk: a note could not be saved", e);
        // A newer draft may already be queued, with dirty cleared by its flush(). Never restore
        // an older failed draft over that queued save, even if nothing is currently dirty.
        if (savingRevision !== revision) return;
        if (!dirty) { dirty = true; value = v; }
        const again = !disposed && timer === undefined && retries < MAX_RETRIES;
        status(retries >= MAX_RETRIES ? "failed" : "error");
        if (again) { retries++; timer = setTimeout(flush, RETRY_MS); }
      },
    );
    return chain;
  }

  return {
    change(v) {
      revision++;
      value = v;
      dirty = true;
      retries = 0;
      status("pending");
      stop();
      timer = setTimeout(flush, delay);
    },
    flush,
    busy: () => dirty || running > 0,
    unsaved: () => (dirty ? value : undefined),
    dispose() { disposed = true; stop(); },
  };
}
