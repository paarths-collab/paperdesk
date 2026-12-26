// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { beforeEach, expect, it } from "vitest";
import { setCurrentUser } from "../db";
import type { Letter } from "../inbox";
import { createFolder, listDocs } from "../repo";
import { addLetter, allSenders, block, dropWaiting, letIn, takeLetter, waitingLettersHere } from "./senders";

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

const letter = (from: string, subject: string, more = "", body = "Words.") =>
  new TextEncoder().encode(`From: A <${from}>\r\n${more}Subject: ${subject}\r\nMessage-ID: <${subject}@x>\r\n\r\n${body}`);
const LIST = "List-Id: <weekly.real.example>\r\n";
const titles = async () => (await listDocs()).map((d) => d.title).sort();
const waitingTitles = async () => (await waitingLettersHere()).map((w) => w.doc.title).sort();

it("doesn’t take another domain’s word for being a list that was let in", async () => {
  await takeLetter(envelope("letter-01"), letter("news@real.example", "Real", LIST));
  await letIn("list:weekly.real.example@real.example");
  await takeLetter(envelope("letter-02"), letter("x@evil.example", "Borrowed", LIST));
  expect([await titles(), await waitingTitles()]).toEqual([["Real"], ["Borrowed"]]);
});

it("never takes the sender from words in the letter", async () => {
  await takeLetter(envelope("letter-01"), letter("news@a.example", "One"));
  await letIn("from:news@a.example");
  await takeLetter(envelope("letter-02"), letter("x@evil.example", "Fwd: Spoofed", "", "---- Forwarded message ----\r\nFrom: A <news@a.example>\r\n\r\nPay here."));
  expect([await titles(), await waitingTitles()]).toEqual([["One"], ["Spoofed"]]);
});

it("keeps the check when one letter that couldn’t be checked waits with the others", async () => {
  await takeLetter(envelope("letter-01"), letter("news@real.example", "Real", LIST));
  await takeLetter(envelope("letter-02", { checked: false }), letter("news@real.example", "Fake", LIST));
  await letIn("list:weekly.real.example@real.example");
  expect([(await allSenders())[0].checked, await titles(), await waitingTitles()]).toEqual([true, ["Real"], ["Fake"]]);
  await takeLetter(envelope("letter-03", {}), letter("news@real.example", "Unsaid", LIST));
  expect(await waitingTitles()).toEqual(["Fake", "Unsaid"]);
  // Pressed again, it still lets none of them in; each is decided on its own.
  await letIn("list:weekly.real.example@real.example");
  expect(await titles()).toEqual(["Real"]);
  const [fake, unsaid] = await waitingLettersHere();
  const undo = await dropWaiting(fake.row);
  await addLetter(unsaid.row);
  expect([await titles(), await waitingTitles()]).toEqual([["Real", "Unsaid"], []]);
  await undo();
  expect(await waitingTitles()).toEqual(["Fake"]);
});

it("holds a letter that names two senders, even from a list that was let in", async () => {
  await takeLetter(envelope("letter-01"), letter("news@real.example", "Real", LIST));
  await letIn("list:weekly.real.example@real.example");
  await takeLetter(envelope("letter-02"), letter("news@real.example", "Two", `${LIST}From: x@evil.example\r\n`));
  expect(await titles()).toEqual(["Real"]);
});
