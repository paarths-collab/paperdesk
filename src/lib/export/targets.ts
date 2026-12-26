// Where things can go. Each place has two lines of help, the kinds it can take, and makes its file or files from
// what was gathered.
import { calendarOf, zoneHere } from "../calendar";
import type { Task } from "../types";
import { ankiTsv, type AnkiNames } from "./anki";
import { dateOf, safeName, titleOf, type Bundle, type Kind, type Link, type Out } from "./base";
import { markdownFiles, readingHtml, readingText } from "./markdown";
import { readwiseCsv, tableFiles } from "./tables";
import { todoistFiles } from "./todoist";
import { zipWriter } from "./zip";
import { bibtex, ris } from "./zotero";

export type TargetId = "read" | "obsidian" | "notion" | "logseq" | "anki" | "calendar" | "todoist" | "zotero" | "readwise" | "table" | "ereader";
export interface Target { id: TargetId; name: string; takes: Kind[]; help: [string, string] }

export const TARGETS: Target[] = [
  { id: "read", name: "A file to read", takes: ["highlights", "notes", "cards", "actions"], help: ["A tidy page or a plain text file, readable anywhere.", "Open the page in your browser and choose Print to get paper or a PDF."] },
  { id: "obsidian", name: "Obsidian", takes: ["highlights", "notes", "cards", "actions"], help: ["One Markdown note for each item, with properties and links back here.", "Unzip if needed, then drag the files into your vault."] },
  { id: "notion", name: "Notion", takes: ["highlights", "notes", "cards", "actions"], help: ["In Notion on a computer: Settings, Import, then Text & Markdown or CSV.", "A CSV makes a new database each time. Importing it twice makes doubles."] },
  { id: "logseq", name: "Logseq", takes: ["highlights", "notes", "cards", "actions"], help: ["One page for each item, with properties and bullets.", "Put the files into the “pages” folder of your graph. The newer database app imports them into a new graph."] },
  { id: "anki", name: "Anki", takes: ["cards"], help: ["In Anki: File, then Import, and choose this file. Importing a newer one updates the same cards.", "Tags on those cards are replaced by the ones from here."] },
  { id: "calendar", name: "Calendar", takes: ["actions"], help: ["Open the file with your calendar, or in Google Calendar on a computer: Settings, Import.", "Google may leave the alert out: set a default notification for that calendar."] },
  { id: "todoist", name: "Todoist", takes: ["actions"], help: ["In Todoist on a computer: open a project, the three dots, then Import from CSV.", "Ticked actions are left out. Importing twice makes doubles."] },
  { id: "zotero", name: "Zotero", takes: ["highlights", "notes"], help: ["In Zotero: File, then Import, and choose this file.", "Importing it again adds the items a second time."] },
  { id: "readwise", name: "Readwise", takes: ["highlights"], help: ["On readwise.io open Import and upload this CSV.", "Highlights are hard to remove there, so look at the preview first."] },
  { id: "table", name: "A table", takes: ["highlights", "notes", "cards", "actions"], help: ["CSV files for Excel, Numbers, LibreOffice or Google Sheets.", "One table for each kind of thing."] },
  { id: "ereader", name: "E-reader", takes: ["highlights"], help: ["For Kindle: upload the EPUB at amazon.com/sendtokindle (up to 200 MB).", "For Kobo and others: copy it to the reader with its cable."] },
];
export const targetOf = (id: TargetId): Target => TARGETS.find((t) => t.id === id)!;

export interface Options {
  /** For a file to read: a page or plain text. For Zotero: RIS or BibTeX. */
  format: string;
  anki: AnkiNames;
  link: Link;
}

const text = (name: string, data: string, type = "text/plain"): Out => ({ name, data, type: `${type};charset=utf-8` });
export const fileTitle = (b: Bundle): string => (b.groups.length === 1 ? safeName(titleOf(b.groups[0].source), new Set(), 80) : "Paperdesk");

/** The files for a place (not the e-reader's, which is made from the item itself). Empty when there is nothing for it. */
export function filesFor(id: TargetId, b: Bundle, o: Options): Out[] {
  const name = fileTitle(b), has = (k: "marks" | "notes" | "cards" | "actions") => b.groups.some((g) => g[k].length);
  const any = has("marks") || has("notes") || has("cards") || has("actions");
  switch (id) {
    case "read": return !any ? [] : o.format === "txt" ? [text(`${name}.txt`, readingText(b))] : [text(`${name}.html`, readingHtml(b, b.groups.length === 1 ? titleOf(b.groups[0].source) : "From Paperdesk"), "text/html")];
    case "obsidian": case "logseq": case "notion": return markdownFiles(b, id, o.link);
    case "anki": return has("cards") ? [text("paperdesk-anki.tsv", ankiTsv(b, o.anki), "text/tab-separated-values")] : [];
    case "calendar": {
      const list = b.groups.flatMap((g) => g.actions.filter((t) => !t.done && (t.remind || t.due)).map((task) => ({ task, from: g.source ? titleOf(g.source) : "" })));
      return list.length ? [text("paperdesk-reminders.ics", calendarOf(list), "text/calendar")] : [];
    }
    case "todoist": return todoistFiles(b, zoneHere());
    case "zotero": return b.groups.some((g) => g.source && (g.marks.length || g.notes.length)) ? [o.format === "bib" ? text(`${name}.bib`, bibtex(b), "application/x-bibtex") : text(`${name}.ris`, ris(b), "application/x-research-info-systems")] : [];
    case "readwise": return has("marks") ? [text("paperdesk-readwise.csv", readwiseCsv(b, o.link), "text/csv")] : [];
    case "table": return tableFiles(b, o.link);
    default: return [];
  }
}

/** One file to save: the only one, or a zip of them all with everything in one folder. */
export async function packed(files: Out[], name: string): Promise<{ name: string; blob: Blob }> {
  if (files.length === 1) {
    const [f] = files;
    return { name: f.name, blob: typeof f.data === "string" ? new Blob([f.data], { type: f.type }) : f.data };
  }
  const zip = zipWriter(), folder = safeName(`${name} ${dateOf(Date.now())}`);
  for (const f of files) await zip.add(`${folder}/${f.name}`, f.data);
  return { name: `${folder}.zip`, blob: zip.finish() };
}

/** A daily, weekday or weekly time to read, as the calendar takes an action. */
export function readingTime(time: string, repeat: Task["repeat"], now = Date.now()): Task {
  return { id: `reading-time-${repeat}`, docId: "", highlightId: "", text: "Time to read", done: false, doneAt: 0, due: 0, repeat, remind: time, log: [], created: now, updatedAt: now, deleted: false };
}
