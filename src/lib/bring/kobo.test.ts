// Made-up databases in the shape of a Kobo’s, written by SQLite itself and read back by our own small reader.
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startWork } from "../import/steps";
import { isKoboDb, readKoboDb } from "./kobo-db";
import { isSqlite, openSqlite } from "./sqlite";

interface Db { exec(sql: string): void; prepare(sql: string): { run(...v: unknown[]): void }; close(): void }
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (path: string) => Db };

const folders: string[] = [];
afterEach(() => folders.splice(0).forEach((f) => rmSync(f, { recursive: true, force: true })));

const BOOKMARK = "CREATE TABLE Bookmark ( BookmarkID TEXT NOT NULL, VolumeID TEXT NOT NULL, ContentID TEXT NOT NULL, StartContainerPath TEXT NOT NULL, StartContainerChildIndex INTEGER NOT NULL, StartOffset INTEGER NOT NULL, EndContainerPath TEXT NOT NULL, EndContainerChildIndex INTEGER NOT NULL, EndOffset INTEGER NOT NULL, Text TEXT, Annotation TEXT, ExtraAnnotationData BLOB, DateCreated TEXT, ChapterProgress REAL NOT NULL DEFAULT 0, Hidden BOOL NOT NULL DEFAULT 0, Type TEXT, Color INTEGER DEFAULT 0, PRIMARY KEY (BookmarkID) )";
const CONTENT = "CREATE TABLE content (ContentID TEXT NOT NULL, ContentType TEXT NOT NULL, BookID TEXT, Title TEXT, Attribution TEXT, BookTitle TEXT, Language TEXT, VolumeIndex INTEGER, ___FileOffset INTEGER, ___FileSize INTEGER, PRIMARY KEY (ContentID))";
const EMMA = "file:///mnt/onboard/Jane Austen/Emma.epub";

/** A Kobo database on disk. With `wal`, the newest rows are only in the file beside it. */
function kobo(marks: number, { version = 176, wal = false, pageSize = 1024, long = "" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "kobo-"));
  folders.push(dir);
  const path = join(dir, "KoboReader.sqlite");
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA page_size=${pageSize}; ${BOOKMARK}; ${CONTENT}; CREATE TABLE DbVersion(version INTEGER); INSERT INTO DbVersion VALUES(${version}); CREATE TABLE WordList(Text TEXT PRIMARY KEY, VolumeId TEXT, DictSuffix TEXT, DateCreated TEXT); CREATE TABLE user(UserID TEXT, UserKey TEXT)`);
  const content = db.prepare("INSERT INTO content VALUES (?,?,?,?,?,?,?,?,?,?)");
  content.run(EMMA, "6", null, "Emma", "Jane Austen", null, "en", null, null, null);
  content.run(`${EMMA}#(0)one.xhtml`, "9", EMMA, "Chapter I", null, "Emma", null, 0, 0, 50);
  content.run(`${EMMA}#(1)two.xhtml`, "9", EMMA, "OEBPS/two.xhtml", null, "Emma", null, 1, 50, 50);
  const mark = db.prepare("INSERT INTO Bookmark VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  const add = (i: number, type: string | null, text: string | null, note: string | null, hidden: string | number = "false", color = 0, file = "#(0)one.xhtml") =>
    mark.run(`id-${i}`, EMMA, EMMA + file, "p1", 0, i, "p1", 0, i + 20, text, note, null, "2023-01-13T23:30:04.198", i / (marks + 10), hidden, type, color);
  if (wal) db.exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; PRAGMA wal_checkpoint(TRUNCATE)");
  for (let i = 0; i < marks; i++) add(i, "highlight", `Emma Woodhouse, handsome, clever, and rich ${i}${long}`, null);
  add(marks, "note", "a comfortable home", "Mine", 0, 4, "#(1)two.xhtml");
  add(marks + 1, "dogear", null, null);
  add(marks + 2, "highlight", "was removed", null, "true");
  add(marks + 3, "markup", null, null);
  db.prepare("INSERT INTO WordList VALUES (?,?,?,?)").run("vexation", EMMA, "-en", "2023-02-01T10:00:00Z");
  db.prepare("INSERT INTO user VALUES (?,?)").run("someone", "secret");
  const bytes = () => ({ db: new Uint8Array(readFileSync(path)), wal: existsSync(`${path}-wal`) ? new Uint8Array(readFileSync(`${path}-wal`)) : undefined });
  const out = bytes();
  db.close();
  return out;
}

describe("the SQLite reader", () => {
  it("reads rows across many pages, long values and only the columns asked for", () => {
    const long = " and seemed to unite".repeat(400);
    const { db } = kobo(300, { pageSize: 512, long });
    expect(isSqlite(db)).toBe(true);
    const rows = [...openSqlite(db).rows("Bookmark", ["Text", "Color", "Nothing"])];
    expect(rows).toHaveLength(304);
    expect(rows[299]).toEqual({ text: `Emma Woodhouse, handsome, clever, and rich 299${long}`, color: 0, nothing: null });
  });

  it("sees what is still only in the -wal file", () => {
    const { db, wal } = kobo(40, { wal: true });
    expect([...openSqlite(db).rows("Bookmark", ["Text"])]).toHaveLength(0);
    expect([...openSqlite(db, wal).rows("Bookmark", ["Text"])]).toHaveLength(44);
  });

  it("says so when a file is cut off", () => {
    const { db } = kobo(100);
    expect(() => [...openSqlite(db.subarray(0, 4096)).rows("Bookmark", ["Text"])]).toThrow(/damaged/);
    expect(() => openSqlite(new Uint8Array(200))).toThrow();
  });
});

describe("KoboReader.sqlite", () => {
  const read = async (o: Parameters<typeof kobo>[1] = {}) => {
    const { db, wal } = kobo(2, o);
    const open = openSqlite(db, wal);
    expect(isKoboDb(open)).toBe(true);
    return readKoboDb(open, startWork());
  };

  it("brings highlights with chapters and colours, notes, and saved words", async () => {
    const out = await read();
    expect(out.books).toHaveLength(1);
    expect(out.books[0]).toMatchObject({ title: "Emma", author: "Jane Austen", source: "kobo" });
    expect(out.books[0].marks.map((m) => [m.kind, m.text, m.note, m.color, m.chapter])).toEqual([
      ["highlight", "Emma Woodhouse, handsome, clever, and rich 0", "", "yellow", "Chapter I"],
      ["highlight", "Emma Woodhouse, handsome, clever, and rich 1", "", "yellow", "Chapter I"],
      ["highlight", "a comfortable home", "Mine", "", "Chapter I"],
      ["bookmark", "", "", "", "Chapter I"],
    ]);
    expect(out.books[0].marks[0].created).toBe(Date.UTC(2023, 0, 13, 23, 30, 4, 198));
    expect(out.words).toEqual([{ word: "vexation", book: "Emma", created: Date.UTC(2023, 1, 1, 10) }]);
    expect(out.notes).toEqual(["One drawing made with a stylus stays on your Kobo."]);
    expect(JSON.stringify(out)).not.toContain("secret");
  });

  it("reads a newer database and says calmly that it is newer", async () => {
    const out = await read({ version: 240 });
    expect(out.books[0].marks).toHaveLength(4);
    expect(out.notes[0]).toMatch(/newer Kobo software/);
  });
});
