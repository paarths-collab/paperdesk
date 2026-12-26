// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { setCurrentUser } from "../db";
import type { Letter } from "../inbox";
import { createFolder, listDocs } from "../repo";
import { allSenders, block, letIn, takeLetter, waitingLettersHere } from "./senders";

beforeEach(() => setCurrentUser(`mail-${crypto.randomUUID()}`));
const envelope = (id: string, meta: Record<string, unknown> = { checked: true }): Letter => ({ id, kind: "mail", door: "d", sender: "", received: 1, size: 1, meta });
const raw = (n: number, from = "news@a.example") => new TextEncoder().encode(`From: A <${from}>\r\nSubject: Issue ${n}\r\nMessage-ID: <${n}@a>\r\n\r\nWords of issue ${n}.`);

it("holds a new sender's letters until they are let in; after that they go straight in, into the folder", async () => {
  await takeLetter(envelope("letter-01"), raw(1));
  await takeLetter(envelope("letter-02"), raw(2));
  await takeLetter(envelope("letter-02"), raw(2)); // the same letter on a second device
  expect(await listDocs()).toEqual([]);
  expect((await waitingLettersHere()).map((w) => w.doc.title)).toEqual(["Issue 1", "Issue 2"]);
  const folder = await createFolder("News");
  await letIn("from:news@a.example", { folder: folder.id, tags: ["weekly"] });
  expect(await waitingLettersHere()).toEqual([]);
  await takeLetter(envelope("letter-03"), raw(3));
  const docs = await listDocs();
  expect(docs.map((d) => d.id).sort()).toEqual(["mail-letter-01", "mail-letter-02", "mail-letter-03"]);
  expect(docs.every((d) => d.folderId === folder.id && d.tags.includes("weekly") && d.extractor === "mail")).toBe(true);
  await takeLetter(envelope("letter-04", { checked: false }), raw(4));
  expect((await waitingLettersHere()).map((w) => w.doc.title)).toEqual(["Issue 4"]);
});

it("blocks a sender, with a way back", async () => {
  await takeLetter(envelope("letter-01"), raw(1));
  const undo = await block("from:news@a.example");
  await takeLetter(envelope("letter-02"), raw(2));
  expect([await waitingLettersHere(), await listDocs()]).toEqual([[], []]);
  expect((await allSenders())[0].state).toBe("blocked");
  await undo();
  expect(await allSenders()).toEqual([]);
  expect((await waitingLettersHere()).map((w) => w.doc.title)).toEqual(["Issue 1"]);
});
