// Share links that lead to a file without any key: Dropbox's, and Google Docs and Slides that are open to anyone with
// the link. Pure rewriting, used by the app and, to decide what it may fetch, by the server.

export type Service = "dropbox" | "google";
export type Shared =
  /** `urls` are tried in turn until one gives the file. */
  | { service: Service; urls: string[] }
  /** A link that has no honest way without a key: what to do instead. */
  | { tell: string };

export const DOWNLOAD_FIRST = "Paperdesk can’t fetch a Google Drive link like this one. Download the file, then choose it under Upload a file.";
const FOLDER = "This is a link to a folder. Open it, then copy the link of one file.";
const SHEET = "This is a spreadsheet, not something to read through.";

const under = (host: string, name: string) => host === name || host.endsWith(`.${name}`);

/** May the server go there for a file of this service? Asked again at every redirect. */
export function allowedHost(service: Service, url: URL): boolean {
  if (url.protocol !== "https:" || url.port) return false;
  const h = url.hostname;
  return service === "dropbox" ? under(h, "dropbox.com") || under(h, "dropboxusercontent.com") : h === "docs.google.com" || h.endsWith(".googleusercontent.com");
}

/** Null for any other link: that is an article's address. */
export function sharedLink(address: string): Shared | null {
  let u: URL;
  try { u = new URL(address); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^www\./, ""), path = u.pathname.replace(/\/u\/\d+(?=\/)/, "");
  if (host === "dropbox.com" || host === "dl.dropboxusercontent.com") {
    if (/^\/(sh\/|scl\/fo\/)/.test(path)) return { tell: FOLDER };
    if (!/^\/(s|scl\/fi)\/./.test(path)) return null;
    u.protocol = "https:";
    u.searchParams.delete("raw");
    u.searchParams.set("dl", "1");
    return { service: "dropbox", urls: [u.href] };
  }
  if (host === "docs.google.com") {
    // A page "published to the web" (/d/e/…) is an ordinary web page.
    const [, kind, id] = /^\/(document|presentation|spreadsheets)\/d\/(?!e\/)([\w-]{10,})/.exec(path) ?? [];
    if (!id) return null;
    if (kind === "spreadsheets") return { tell: SHEET };
    const base = `https://docs.google.com/${kind}/d/${id}/export`;
    return { service: "google", urls: kind === "document" ? [`${base}?format=epub`, `${base}?format=md`] : [`${base}/pdf`] };
  }
  if (host === "drive.google.com") return /^\/(drive\/)?folders\//.test(path) ? { tell: FOLDER } : /^\/(file\/d\/|open$|uc$)/.test(path) ? { tell: DOWNLOAD_FIRST } : null;
  return null;
}
