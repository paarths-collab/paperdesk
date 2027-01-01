// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../../lib/find", async (load) => ({ ...(await load<typeof import("../../lib/find")>()), findNames: vi.fn(), findLately: vi.fn(), holdSearch: vi.fn(() => () => {}) }));
import { findLately, findNames, type Names } from "../../lib/find";
import { byText, cleanup, click, flush, render, type } from "../test-utils";
import { openJump, QuickKey } from "./QuickKey";

const item = (id: string, title: string, openedAt = 0): Names["items"][number] => ({ id, title, author: "", kind: "article", openedAt });
const NAMES: Names = { items: [item("lamp", "The lamp room", Date.now()), item("tea", "Tea at four", Date.now() - 1000), item("sea", "The sea")], notes: [{ id: "n1", title: "Evening plan", about: "" }], folders: [] };

beforeEach(() => {
  history.replaceState(null, "", "#/library");
  vi.mocked(findNames).mockResolvedValue(NAMES);
  vi.mocked(findLately).mockResolvedValue(NAMES.items.slice(0, 2));
});
afterEach(cleanup);

const press = async (init: KeyboardEventInit, on: Element = document.activeElement ?? document.body) => {
  const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  await act(async () => { on.dispatchEvent(e); });
  await flush();
  return e;
};
const ctrlK = (on?: Element) => press({ key: "k", code: "KeyK", ctrlKey: true }, on);
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const opened = () => vi.waitFor(async () => { await flush(1); expect(dialog()?.querySelector('[role="option"]')).toBeTruthy(); return dialog()!; });
const field = () => dialog()!.querySelector<HTMLInputElement>("input")!;
const options = () => [...dialog()!.querySelectorAll<HTMLElement>('[role="option"]')];
const listed = () => options().map((o) => o.querySelector(".qs-name")!.textContent);
/** The place that Enter would open: what a screen reader is told, and what is seen as chosen, must be the same one. */
const chosen = () => {
  const told = document.getElementById(field().getAttribute("aria-activedescendant")!)!;
  expect(options().filter((o) => o.getAttribute("aria-selected") === "true")).toEqual([told]);
  return told.querySelector(".qs-name")!.textContent;
};

describe("the quick switch", () => {
  it("opens with the key, lists what was opened last and the screens, and gives focus back", async () => {
    const el = await render(<><button>Before</button><QuickKey reading={false} /></>), before = el.querySelector("button")!;
    before.focus();
    expect((await ctrlK()).defaultPrevented).toBe(true);
    await opened();
    expect(document.activeElement).toBe(field());
    expect(field().getAttribute("role")).toBe("combobox");
    expect(document.getElementById(field().getAttribute("aria-controls")!)!.getAttribute("role")).toBe("listbox");
    expect([...dialog()!.querySelectorAll('[role="group"]')].map((g) => g.getAttribute("aria-label"))).toEqual(["Opened last", "Go to"]);
    expect(listed().slice(0, 3)).toEqual(["The lamp room", "Tea at four", "Home"]);
    await press({ key: "Escape" });
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(before);
  });
  it("moves with the arrows while typing, and opens the chosen place with Enter", async () => {
    await render(<QuickKey reading={false} />);
    await ctrlK(document.body); await opened();
    expect(chosen()).toBe("The lamp room");
    await press({ key: "ArrowDown" }); expect(chosen()).toBe("Tea at four");
    await type(field(), "the"); // a new list starts at its top
    expect(chosen()).toBe("The lamp room");
    await press({ key: "ArrowUp" }); expect(chosen()).toBe("Search everywhere for “the”");
    await press({ key: "ArrowDown" }); await press({ key: "ArrowDown" }); expect(chosen()).toBe("The sea");
    await press({ key: "Enter" });
    expect(location.hash).toBe("#/read/sea");
    expect(dialog()).toBeNull();
  });
  it("searches everywhere for what has no such name", async () => {
    await render(<QuickKey reading={false} />);
    await ctrlK(document.body); await opened();
    await type(field(), " quiet attention ");
    expect(options()).toHaveLength(1);
    await press({ key: "Enter" });
    expect(location.hash).toBe("#/explore?q=quiet+attention");
  });
  it("opens from a button too, and closes with ×, with the key, and beside the window", async () => {
    await render(<QuickKey reading={false} />);
    const open = async () => { await act(async () => openJump()); await opened(); };
    await open();
    await click(dialog()!.querySelector('[aria-label="Close"]'));
    expect(dialog()).toBeNull();
    await open();
    await ctrlK();
    expect(dialog()).toBeNull();
    await open();
    await act(async () => { dialog()!.parentElement!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    expect(dialog()).toBeNull();
  });
  it("keeps its keys from the page behind", async () => {
    const behind = vi.fn();
    document.addEventListener("keydown", behind);
    await render(<QuickKey reading />);
    await ctrlK(document.body); await opened();
    behind.mockClear();
    for (const key of ["j", " ", "/", "ArrowDown", "Escape"]) await press({ key });
    document.removeEventListener("keydown", behind);
    expect(behind).not.toHaveBeenCalled();
  });
  it("doesn’t wait for the names of everything", async () => {
    let read = (_: Names) => {};
    vi.mocked(findNames).mockReturnValue(new Promise((done) => { read = done; }));
    await render(<QuickKey reading={false} />);
    await ctrlK(document.body); await opened();
    expect(listed().slice(0, 3)).toEqual(["The lamp room", "Tea at four", "Home"]);
    await type(field(), "sea");
    expect(byText(dialog()!, "a", "The sea")).toBeNull();
    await act(async () => read(NAMES));
    expect(chosen()).toBe("The sea");
  });
  it("still leads to the screens when nothing can be read", async () => {
    vi.mocked(findLately).mockRejectedValue(new Error("closed"));
    vi.mocked(findNames).mockRejectedValue(new Error("closed"));
    await render(<QuickKey reading={false} />);
    await ctrlK(document.body); await opened();
    expect(byText(dialog()!, "a", "Settings")!.getAttribute("href")).toBe("#/settings");
  });
});

describe("when the key belongs to something else", () => {
  it("leaves an editor alone, where it makes a link", async () => {
    const el = await render(<><div contentEditable suppressContentEditableWarning tabIndex={0}><p>A note</p></div><QuickKey reading={false} /></>);
    expect((await ctrlK(el.querySelector("p")!)).defaultPrevented).toBe(false);
    expect(dialog()).toBeNull();
  });
  it("opens over the page while reading, but not from a field there", async () => {
    const el = await render(<><input /><article tabIndex={0}>Text</article><QuickKey reading /></>);
    expect((await ctrlK(el.querySelector("input")!)).defaultPrevented).toBe(false);
    expect(dialog()).toBeNull();
    await ctrlK(el.querySelector("article")!); await opened();
  });
  it("opens from a field on the other screens", async () => {
    const el = await render(<><input /><QuickKey reading={false} /></>);
    await ctrlK(el.querySelector("input")!); await opened();
  });
  it("leaves an open window alone, and a key that was used already", async () => {
    const el = await render(<><div aria-modal="true" role="alertdialog"><button>Stay</button></div><QuickKey reading={false} /></>);
    await ctrlK(el.querySelector("button")!);
    expect(document.querySelector(".qs")).toBeNull();
    cleanup();
    const used = (e: Event) => e.preventDefault();
    document.addEventListener("keydown", used);
    await render(<QuickKey reading />);
    await ctrlK(document.body);
    document.removeEventListener("keydown", used);
    expect(dialog()).toBeNull();
  });
  it("knows the key by its place on a keyboard without Latin letters, and takes no other", async () => {
    await render(<QuickKey reading={false} />);
    await press({ key: "k", code: "KeyK" }, document.body);
    await press({ key: "k", code: "KeyK", ctrlKey: true, shiftKey: true }, document.body);
    await press({ key: "t", code: "KeyK", ctrlKey: true }, document.body); // Dvorak: this is a T
    expect(dialog()).toBeNull();
    await press({ key: "л", code: "KeyK", ctrlKey: true }, document.body);
    await opened();
  });
});
