import { expect, it } from "vitest";
import type { Letter } from "./inbox";
import { arrivedText } from "./inboxKinds";

const letter = (id: string, kind: Letter["kind"], meta: Record<string, unknown> = {}): Letter => ({ id, kind, door: "d", sender: "", received: 1, size: 1, meta });

it("says what arrived and from where, and leads to the player when asked to be heard", () => {
  expect(arrivedText([1, 2, 3].map((n) => letter(`${n}`, "in", { from: "Shortcuts" }))).text).toBe("3 things arrived from Shortcuts");
  expect(arrivedText([letter("a", "mail")])).toMatchObject({ text: "A letter arrived", href: "#/letters" });
  expect(arrivedText([letter("b", "in", { from: "n8n", listen: true })])).toMatchObject({ href: "#/read/in-b?do=listen", label: "Listen" });
});
