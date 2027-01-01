import { expect, it, vi } from "vitest";
import type { Letter } from "./inbox";
import { arrivedText, startLetterBox } from "./inboxKinds";

const box = vi.hoisted(() => ({ arrived: (_: unknown[]) => {} }));
vi.mock("./inbox", () => ({ onArrived: (fn: (l: unknown[]) => void) => { box.arrived = fn; }, understands: () => {}, startInbox: () => {} }));
vi.mock("./connect", () => ({ startConnect: () => {} }));

const letter = (id: string, kind: Letter["kind"], meta: Record<string, unknown> = {}): Letter => ({ id, kind, door: "d", sender: "", received: 1, size: 1, meta });

it("says what arrived and from where, and leads to the player when asked to be heard", () => {
  expect(arrivedText([1, 2, 3].map((n) => letter(`${n}`, "in", { from: "Shortcuts" }))).text).toBe("3 things arrived from Shortcuts");
  expect(arrivedText([letter("a", "mail")])).toMatchObject({ text: "A letter arrived", href: "#/letters" });
  expect(arrivedText([letter("b", "in", { from: "n8n", listen: true })])).toMatchObject({ href: "#/read/in-b?do=listen", label: "Listen" });
});

it("says nothing about letters to someone who is looking at them", () => {
  const said: string[] = [];
  vi.stubGlobal("location", { hash: "#/letters" });
  startLetterBox((text) => said.push(text));
  box.arrived([letter("a", "mail")]);
  expect(said).toEqual([]);
  location.hash = "#/";
  box.arrived([letter("b", "mail")]);
  expect(said).toEqual(["A letter arrived"]);
  vi.unstubAllGlobals();
});
