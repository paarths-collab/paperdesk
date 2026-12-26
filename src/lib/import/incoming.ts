// Files chosen on a page of their own (public/pick) wait here for the app: a small database apart from the library,
// emptied as it is read, and of what is older than a day. public/pick/incoming.js writes it in the same shape.
const DB = "paperdesk-incoming", STORE = "files", DAY = 86_400_000;

export interface Incoming { name: string; type: string; blob: Blob; at: number }

const done = <T>(r: IDBRequest<T>) => new Promise<T>((yes, no) => { r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });

export async function takeIncoming(now = Date.now()): Promise<File[]> {
  const open = indexedDB.open(DB, 1);
  open.onupgradeneeded = () => { open.result.createObjectStore(STORE, { autoIncrement: true }); };
  const db = await done(open);
  try {
    const store = db.transaction(STORE, "readwrite").objectStore(STORE);
    const all = store.getAll() as IDBRequest<Incoming[]>;
    const rows = await done(all);
    await done(store.clear());
    return rows.filter((r) => now - r.at < DAY && r.blob).map((r) => new File([r.blob], r.name, { type: r.type }));
  } finally {
    db.close();
  }
}
