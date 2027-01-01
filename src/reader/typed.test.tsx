// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useTyped } from "./typed";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null, field: ReturnType<typeof useTyped<string>>;
function Field() { field = useTyped("d1:ask", ""); return null; }
const open = () => act(async () => { root = createRoot(document.createElement("div")); root.render(<Field />); });
const close = () => act(async () => { root?.unmount(); root = null; });

beforeEach(() => localStorage.clear());
afterEach(close);

describe("words typed but not yet sent", () => {
  it("are there again when the field is opened again, until they are forgotten", async () => {
    await open();
    await act(async () => field[1]("Why does it matter"));
    await close();
    await open();
    expect(field[0]).toBe("Why does it matter");
    await act(async () => field[2]());
    await close();
    await open();
    expect(field[0]).toBe("");
  });

  it("leave nothing behind when the field is emptied again", async () => {
    await open();
    await act(async () => field[1]("Why"));
    await act(async () => field[1](""));
    expect(localStorage.length).toBe(0);
  });
});
