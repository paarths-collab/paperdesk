// Bookmarks as browsers export them (Chrome, Edge, Firefox, Safari with its Reading List, Raindrop), and Pocket's
// older "ril_export.html". Parsed as HTML: the tags are never closed, and patterns would break on them.
import { addLink, tagList, when } from "./fields";
import { emptyList, type ListRead } from "./types";

export const isBookmarks = (text: string) => /<!DOCTYPE NETSCAPE-Bookmark-file-1>/i.test(text.slice(0, 500));
export const isPocketHtml = (text: string) => /<title>\s*Pocket Export\s*<\/title>/i.test(text.slice(0, 2000));

export function readBookmarks(text: string): ListRead {
  const out = emptyList("browser"), page = new DOMParser().parseFromString(text, "text/html");
  // A folder is a heading followed by a list: the folders of a link are the headings of the lists it lies in. Safari
  // closes nothing and has no outer list, so the elements are walked in the order they stand.
  const folders: { name: string; list: Element }[] = [];
  let pending = "";
  for (const el of page.body.querySelectorAll("h3, dl, a")) {
    while (folders.length && !folders[folders.length - 1].list.contains(el)) folders.pop();
    if (el.tagName === "H3") pending = el.textContent!.trim() || "Folder";
    else if (el.tagName === "DL") { if (pending) folders.push({ name: pending, list: el }); pending = ""; }
    else {
      const names = folders.map((f) => f.name), after = el.parentElement?.nextElementSibling;
      addLink(out, el.getAttribute("href") ?? "", {
        title: el.textContent ?? "", folder: names, added: when(el.getAttribute("add_date") ?? ""), tags: tagList(el.getAttribute("tags") ?? ""),
        note: after?.tagName === "DD" ? (after.firstChild?.textContent ?? "").trim() : "",
      });
    }
  }
  return out;
}

export function readPocketHtml(text: string): ListRead {
  const out = emptyList("pocket"), page = new DOMParser().parseFromString(text, "text/html");
  let done = false;
  for (const el of page.body.querySelectorAll("h1, a")) {
    if (el.tagName === "H1") done = /archive/i.test(el.textContent ?? "");
    else addLink(out, el.getAttribute("href") ?? "", { title: el.textContent ?? "", added: when(el.getAttribute("time_added") ?? ""), tags: tagList(el.getAttribute("tags") ?? ""), read: done });
  }
  return out;
}
