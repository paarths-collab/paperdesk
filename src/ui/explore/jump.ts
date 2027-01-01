// Where the quick switch can take you: every screen, and everything with a name of its own.
import type { Names, Piece } from "../../lib/find";
import { nameScore, readQuery, searchable } from "../../lib/find/match";
import { marked } from "../../lib/find/snippet";
import { folderHref } from "../Folders";
import { kindLabel } from "../library-logic";
import { hrefFor } from "../router";

export interface Jump { href: string; icon: string; name: Piece[]; about: string }
interface Place {
  href: string; icon: string; name: string; about: string;
  /** Folded, for finding it: its name, and what else it may be called. */
  title: string; labels: string;
  /** Counts for a little when two places fit equally well. */
  extra: number;
}
const DAY = 86_400_000, RECENT = 6, MOST = 8;
const place = (href: string, icon: string, name: string, about: string, words: string, extra = 0): Place => ({ href, icon, name, about, title: searchable(name).folded, labels: searchable(words).folded, extra });

const SCREENS: Place[] = [
  place(hrefFor.home(), "home", "Home", "", "start today", 2),
  place(hrefFor.library(), "inbox", "Library", "", "inbox items books articles", 2),
  place(hrefFor.notes(), "note", "Notes", "", "write notepad", 2),
  place(hrefFor.notes() + "?view=highlights", "marker", "Highlights", "", "marked", 2),
  place(hrefFor.practice(), "cards", "Practice", "", "flashcards remember review quiz", 2),
  place(hrefFor.actions(), "target", "Actions", "", "tasks to do habits reminders", 2),
  place(hrefFor.insights(), "chart", "Insights", "", "statistics progress minutes calendar", 2),
  place(hrefFor.explore(), "search", "Explore", "", "search find", 2),
  place(hrefFor.add(), "plus", "Add", "", "save link paste upload pdf new import", 2),
  place(hrefFor.settings(), "settings", "Settings", "", "options preferences", 2),
];
/** Not listed before something is typed: these are looked for by name. */
const SECTIONS: Place[] = ([
  ["appearance", "Appearance", "look theme dark light text size"], ["colours", "Highlight colours", "colors meanings"], ["reading", "Reading", "ways to read modes"],
  ["learning", "Learning", "flashcards quiz recall"], ["shortcuts", "Keyboard shortcuts", "keys gestures"], ["ai", "AI", "artificial intelligence model"], ["privacy", "Privacy", "data"],
  ["voice", "Voice dictation", "microphone speech"], ["backup", "Back up and restore", "backup export file"], ["storage", "Storage", "space device"],
  ["capture", "Capture from my browser", "bookmarklet extension"], ["devices", "Sync", "devices"],
] as const).map(([id, name, words]) => place(hrefFor.settings(id), "settings", name, "Settings", words)).concat(place(hrefFor.recovery(), "history", "Recovery", "", "undo versions trash restore"), place(hrefFor.bring(), "book", "From another reader", "", "kindle kobo google play books apple readwise import highlights"));

/** Everything with a name, ready to be looked through. */
export interface Places { recent: Place[]; all: Place[] }
/** `open` is the item that is on the screen: there is no need to jump to it. */
export function placesOf({ items, notes, folders }: Names, open = "", now = Date.now()): Places {
  const known = items.map((d) => place(hrefFor.read(d.id), d.kind === "book" || d.kind === "pdf" ? "book" : "file", d.title || "Untitled", [d.author, kindLabel(d.kind)].filter(Boolean).join(" · "), d.author,
    d.openedAt ? 3 * Math.exp((d.openedAt - now) / (14 * DAY)) : 0));
  return {
    recent: items.map((d, i) => ({ at: d.id === open ? 0 : d.openedAt, place: known[i] })).filter((x) => x.at > 0).sort((a, b) => b.at - a.at).slice(0, RECENT).map((x) => x.place),
    all: [
      ...known,
      ...folders.map((f) => place(folderHref(f.id), "folder", f.name, `Folder${f.path.includes(" / ") ? ` in ${f.path.slice(0, f.path.lastIndexOf(" / "))}` : ""}`, f.path, 1)),
      ...notes.map((n) => place(hrefFor.notes(n.id), "note", n.title || "Untitled note", n.about ? `Notepad of ${n.about}` : "Note", n.about)),
    ],
  };
}

const plain = ({ href, icon, name, about }: Place): Jump => ({ href, icon, about, name: [{ text: name, mark: false }] });
/** What to list: before typing the items that were opened last and the screens, then what fits the words, the best first. */
export function jumps(q: string, places: Places | null): { recent: Jump[]; screens: Jump[]; found: Jump[] } {
  const terms = readQuery(q);
  if (!terms.length) return { recent: places?.recent.map(plain) ?? [], screens: SCREENS.map(plain), found: [] };
  const found: { score: number; place: Place }[] = [];
  for (const p of [...SCREENS, ...SECTIONS, ...(places?.all ?? [])]) {
    const score = nameScore({ title: p.title, author: "", labels: p.labels }, terms);
    if (score !== null) found.push({ score: score + p.extra, place: p });
  }
  found.sort((a, b) => b.score - a.score);
  return { recent: [], screens: [], found: found.slice(0, MOST).map(({ place: p }) => ({ ...plain(p), name: marked(p.name, terms) })) };
}
