// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import { db } from "../lib/db";
import { TooLong } from "./TooLong";
import { cleanup, makeDoc, render } from "./test-utils";

afterEach(cleanup);
const waiting = () => new Promise((r) => setTimeout(r, 50));

it("names what is too long to sync, once in Settings and on its own page, and says nothing otherwise", async () => {
  const quiet = await render(<TooLong />);
  await waiting();
  expect(quiet.textContent).toBe("");
  cleanup();
  await db().docs.put(makeDoc({ id: "big", title: "Complete Works" }));
  await db().outbox.put({ key: "docs:big", table: "docs", id: "big", v: "1" });
  await db().meta.put({ key: "sync:v1:long", value: { "docs:big": "1" } });
  const settings = await render(<TooLong />);
  await waiting();
  expect(settings.textContent).toBe("Too long to sync, so it stays on this device: Complete Works");
  cleanup();
  const page = await render(<TooLong id="big" />);
  await waiting();
  expect(page.textContent).toBe("Too long to sync, so it stays on this device.");
  cleanup();
  const other = await render(<TooLong id="small" />);
  await waiting();
  expect(other.textContent).toBe("");
});
