// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "../../lib/db";
import { pathItems, readPathIds, saveReadingPath, usePathFocus } from "../../lib/readingPath";
import { byText, cleanup, click, flush, makeDoc, render, submit, type } from "../test-utils";
import { Curriculum } from "./Curriculum";

const docs = [
  makeDoc({ id: "start", title: "Writing", goal: "Protect my focus", folderId: "work", progress: .4 }),
  makeDoc({ id: "b", title: "Focus at work", folderId: "work" }),
  makeDoc({ id: "c", title: "Focus techniques" }),
  makeDoc({ id: "d", title: "Baking bread" }),
  makeDoc({ id: "e", title: "Secret focus", noAi: true }),
];
const inputs = { docs, cards: [], now: Date.now(), pace: 220 };
beforeEach(async () => {
  setCurrentUser(crypto.randomUUID());
  await db().docs.bulkPut(docs);
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await db().delete();
  setCurrentUser(null);
});

function PathTest() {
  const id = usePathFocus(docs);
  return <><Curriculum wide {...inputs} /><output>{id}</output></>;
}

it("lets a reader reorder and save only the item IDs, then update or clear the plan", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const el = await render(<PathTest />);
  const button = (name: string) => byText(el, "button", name);
  expect(el.textContent).not.toContain("Secret");
  expect(el.querySelectorAll("ol a")).toHaveLength(3);
  await click(button("Customize"));
  await click(el.querySelector('[aria-label="Move earlier · Focus at work"]'));
  expect(await readPathIds()).toEqual([]);
  await click(button("Save path"));
  await flush();
  expect(await readPathIds()).toEqual(["b", "start", "c"]);
  expect(el.querySelector("output")?.textContent).toBe("b");
  expect(await db().outbox.count()).toBe(0);
  await click(button("Edit path"));
  await click(el.querySelector('[aria-label="Remove · Focus techniques"]'));
  await click(button("Update path"));
  expect(await readPathIds()).toEqual(["b", "start"]);
  await click(button("Edit path"));
  await click(button("Clear saved path"));
  expect(await readPathIds()).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
});

it("defers the phone view and supports scope and custom topics without retaining the input", async () => {
  const el = await render(<Curriculum wide={false} {...inputs} />);
  expect(el.querySelector(".path-main")).toBeNull();
  await click(el.querySelector("summary"));
  await click(byText(el, "button", "Customize"));
  await click(el.querySelector('[type="checkbox"]'));
  expect(el.querySelectorAll("ol a")).toHaveLength(2);
  await click(el.querySelector('[type="checkbox"]'));
  await type(el.querySelector("input[type=search]"), "baking");
  await submit(el.querySelector("form"));
  expect(el.querySelector("ol li:last-child a")?.getAttribute("href")).toBe("#/read/d?do=learning");
  expect(await readPathIds()).toEqual([]);
});

it("rechecks eligibility for storage and suppresses a prior match as soon as it becomes private", async () => {
  await saveReadingPath(["start", "b", "b"]);
  await db().docs.update("b", { noAi: true });
  await expect(saveReadingPath(["start", "b"])).rejects.toThrow();
  expect(pathItems(await readPathIds(), await db().docs.toArray()).map((d) => d.id)).toEqual(["start"]);
});
