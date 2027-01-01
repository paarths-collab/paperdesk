/* Puts chosen files where the app picks them up (src/lib/import/incoming.ts), and goes back to the app. */
export function keep(files) {
  return new Promise((yes, no) => {
    const open = indexedDB.open("paperdesk-incoming", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("files", { autoIncrement: true });
    open.onerror = () => no(open.error);
    open.onsuccess = () => {
      const db = open.result, change = db.transaction("files", "readwrite");
      for (const f of files) change.objectStore("files").add({ name: f.name, type: f.type, blob: f, at: Date.now() });
      change.oncomplete = () => { db.close(); yes(); };
      change.onerror = () => { db.close(); no(change.error); };
    };
  });
}

/** In a small window: the app behind it takes over. Else this tab becomes the app. */
export function toApp() {
  const there = "#/add?incoming=1";
  try {
    if (window.opener && window.opener.location.origin === location.origin) {
      window.opener.location.hash = there;
      window.close();
      return;
    }
  } catch { /* the window behind belongs to someone else now */ }
  location.replace("/" + there);
}

export const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB";
