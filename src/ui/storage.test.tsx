// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
vi.mock("../lib/pictures", async (real) => ({ ...await real<typeof pictures>(), keptPictures: vi.fn(), itemOffline: vi.fn() }));
vi.mock("../lib/pictureKeeper", async (real) => {
  const did = () => vi.fn(async () => {});
  return { ...await real<typeof keeper>(), usePicturePause: vi.fn(), keepOffline: did(), keepWholeLibrary: did(), stopPictures: did(), forgetPictures: did() };
});
import * as deps from "./deps";
import * as pictures from "../lib/pictures";
import * as keeper from "../lib/pictureKeeper";
import { ItemOffline } from "./ItemOffline";
import { StorageSection } from "./settings/StorageSection";
import { byText, cleanup, click, makeDoc, render } from "./test-utils";

const MB = 1024 * 1024;
beforeEach(() => { localStorage.clear(); vi.mocked(keeper.usePicturePause).mockReturnValue(""); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("Pictures in Settings → Backup and storage", () => {
  async function show(kept: Partial<pictures.Kept> = {}, pause: keeper.Pause = "") {
    vi.mocked(pictures.keptPictures).mockResolvedValue({ items: 0, pictures: 0, bytes: 0, todo: 0, asked: 0, later: 0, laterAsked: 0, ...kept });
    vi.mocked(keeper.usePicturePause).mockReturnValue(pause);
    const el = await render(<StorageSection />), row = byText(el, ".set-row", "Pictures on this device")!;
    return { el, says: () => row.querySelector("p")!.textContent!.trim(), buttons: () => [...row.querySelectorAll("button")].map((b) => b.textContent), press: (name: string) => click(byText(row, "button", name)) };
  }

  it("says what is here and how much it takes", async () => {
    expect((await show()).says()).toBe("None yet.");
    expect((await show({ items: 36, pictures: 1214, bytes: 48 * MB })).says()).toBe("1,214 pictures from 36 items. They take 48 MB, and never more than 500 MB.");
    expect((await show({ items: 1, pictures: 1, bytes: 900 })).says()).toBe("1 picture from 1 item. They take less than 1 MB, and never more than 500 MB.");
  });

  it("gets them for the whole library, and stops when asked", async () => {
    const before = await show();
    expect(before.buttons()).toEqual(["Get them for the whole library"]);
    await before.press("Get them");
    expect(keeper.keepWholeLibrary).toHaveBeenCalledTimes(1);
    const during = await show({ items: 2, pictures: 9, bytes: 2 * MB, todo: 30, asked: 30 });
    expect(during.says()).toContain("Getting the pictures of 30 more items.");
    expect(during.el.querySelector('[role="status"]')!.textContent).toContain("Getting the pictures");
    expect(during.buttons()).toEqual(["Stop", "Remove them"]);
    const stop = byText(during.el, "button", "Stop")!;
    stop.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
    expect(keeper.stopPictures).not.toHaveBeenCalled(); // the second click of a double-click on “Get them”
    await click(stop);
    expect(keeper.stopPictures).toHaveBeenCalledTimes(1);
  });

  it("says why none come in, only when some are still to come", async () => {
    expect((await show({ todo: 1 })).says()).toBe("None yet. Getting the pictures of 1 item.");
    expect((await show({ todo: 1 }, "offline")).says()).toBe("None yet. More pictures come when you’re connected again.");
    expect((await show({ todo: 1 }, "saving")).says()).toContain("the connection is very slow, or this device is saving data");
    expect((await show({ todo: 1 }, "off")).says()).toBe("None yet.");
    expect((await show({}, "offline")).says()).toBe("None yet.");
  });

  it("says it is getting only what it is getting now", async () => {
    // Its site didn't answer: the next try is some while away. Stop still has something to stop.
    const waiting = await show({ items: 1, pictures: 2, bytes: MB, todo: 1, asked: 1, later: 1, laterAsked: 1 });
    expect(waiting.says()).not.toContain("Getting");
    expect(waiting.buttons()).toEqual(["Stop", "Remove them"]);
    expect((await show({ todo: 3, later: 1 })).says()).toBe("None yet. Getting the pictures of 2 items.");
    // Data saving holds what nobody asked for, also while something asked for is on its way.
    vi.mocked(pictures.keptPictures).mockResolvedValue({ items: 0, pictures: 0, bytes: 0, todo: 3, asked: 1, later: 0, laterAsked: 0 });
    vi.mocked(keeper.usePicturePause).mockImplementation((asked) => (asked ? "" : "saving"));
    expect((await render(<StorageSection />)).textContent).toContain("Getting the pictures of 1 item.");
  });

  it("offers nothing that can't work here", async () => {
    for (const pause of ["no-server", "unsupported"] as const) {
      const { says, buttons } = await show({}, pause);
      expect(says()).toContain("You see them while you’re connected.");
      expect(buttons()).toEqual([]);
    }
  });

  it("asks before it removes them", async () => {
    const ask = vi.fn(() => false);
    vi.stubGlobal("confirm", ask);
    const { press } = await show({ items: 2, pictures: 5, bytes: MB });
    await press("Remove them");
    expect(ask).toHaveBeenCalledWith(expect.stringContaining("Remove 5 pictures from this device?"));
    expect(keeper.forgetPictures).not.toHaveBeenCalled();
    ask.mockReturnValue(true);
    await press("Remove them");
    expect(keeper.forgetPictures).toHaveBeenCalledTimes(1);
  });

  it("has a switch for this device", async () => {
    const { el } = await show(), button = el.querySelector('button[aria-label="Keep pictures for offline reading"]')!;
    expect(button.getAttribute("aria-pressed")).toBe("true");
    await click(button);
    expect([button.getAttribute("aria-pressed"), keeper.keepsPictures()]).toEqual(["false", false]);
    await click(button);
    expect([button.getAttribute("aria-pressed"), keeper.keepsPictures()]).toEqual(["true", true]);
  });

  it("shows the size of added files when there are any", async () => {
    expect((await show()).el.textContent).not.toContain("Files you added");
    vi.mocked(deps.filesSize).mockResolvedValueOnce({ files: 3, bytes: 12.4 * MB });
    expect((await show()).el.textContent).toContain("3 original files, 12 MB. They stay on this device.");
  });
});

describe("The offline line on an item's page", () => {
  const doc = makeDoc({ id: "a", html: [1, 2, 3].map((n) => `<img src="https://pictures.example.com/${n}.jpg">`).join("") });
  async function line(now: Awaited<ReturnType<typeof pictures.itemOffline>>, pause: keeper.Pause = "", d = doc) {
    vi.mocked(pictures.itemOffline).mockResolvedValue(now);
    // As the real one: saving data and the switch don't count for what someone asked for.
    vi.mocked(keeper.usePicturePause).mockImplementation((asked) => (asked && (pause === "saving" || pause === "off") ? "" : pause));
    return render(<ItemOffline doc={d} />);
  }
  it("says in a few words what is here", async () => {
    const says = async (...x: Parameters<typeof line>) => (await line(...x)).textContent;
    expect(await says({ here: 0, not: 0 }, "", makeDoc())).toBe("Ready");
    expect(await says({ here: 3, not: 0 })).toBe("Ready, with pictures");
    expect(await says({ here: 1, not: 0, todo: "auto" })).toBe("Getting pictures, 1 of 3");
    expect(await says({ here: 1, not: 0, todo: "auto" }, "offline")).toBe("Text ready, pictures follow when you’re connected");
    expect(await says({ here: 2, not: 1 }, "offline")).toBe("Ready, except for 1 picture");
    expect(await says({ here: 0, not: 0 }, "offline")).toBe("Text ready");
    expect(await says({ here: 0, not: 0 }, "no-server")).toBe("Text ready, pictures need a connection");
  });
  it("never says it is getting what it isn't, and offers the button instead", async () => {
    for (const pause of ["saving", "off"] as const) {
      const el = await line({ here: 0, not: 0, todo: "auto" }, pause);
      expect(el.textContent).toBe("Text ready · Keep the pictures too");
      expect((await line({ here: 0, not: 0, todo: "asked" }, pause)).textContent).toBe("Getting pictures, 0 of 3");
    }
    // A site didn't answer: the next try is a while away.
    expect((await line({ here: 1, not: 1, todo: "auto", later: true })).textContent).toBe("Ready, except for 2 pictures · Try again");
    expect((await line({ here: 1, not: 1, todo: "asked", later: true })).textContent).toBe("Ready, except for 2 pictures · Try again");
  });

  it("offers to keep the pictures, or to try those again that didn't come", async () => {
    await click(byText(await line({ here: 0, not: 0 }), "button", "Keep the pictures too"));
    await click(byText(await line({ here: 1, not: 2 }), "button", "Try again"));
    expect(vi.mocked(keeper.keepOffline).mock.calls).toEqual([["a"], ["a"]]);
  });
});
