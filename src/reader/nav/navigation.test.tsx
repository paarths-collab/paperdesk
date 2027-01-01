// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { db } from "../../lib/db";
import { listBookmarks, putFile } from "../../lib/study";
import { useCommand } from "../reader";
import { settle } from "../test-env";
import { selectWords, showPart, typeInto, type ShowOptions, type Shown } from "../test-reader";
import { ReaderMenu } from "../ReaderMenu";
import { ContentsDrawer } from "./Contents";
import { followLink } from "./links";
import { Navigation } from "./Navigation";
import { chapters, layOut } from "./test-page";

let part: Shown, page: ReturnType<typeof layOut>;
async function open(o: ShowOptions = {}, what = <Navigation />) {
  part = await showPart(what, o);
  page = layOut(part.api);
  await part.act(() => page.scroll(0));
}
beforeEach(async () => { await db().bookmarks.clear(); });
afterEach(async () => { vi.useRealTimers(); await part?.close(); document.body.innerHTML = ""; });

const sheet = () => document.querySelector<HTMLElement>("[role=dialog]");
const rows = () => [...document.querySelectorAll<HTMLElement>(".nv-list .nv-go")];
const titles = () => rows().map((b) => b.querySelector("b")!.textContent);
const marks = async () => (await listBookmarks("d1")).map((b) => [b.offset, b.snippet, b.section]);
const at = (words: string) => part.api.text().indexOf(words);
const lastToast = () => part.toasts[part.toasts.length - 1];

describe("contents", () => {
  it("shows the sections with their minutes, their highlights and where someone is", async () => {
    await open({ html: chapters(5), highlights: [{ id: "h1", docId: "d1", color: "yellow", note: "", start: 24, end: 41, text: "Reading is easier", prefix: "", suffix: "", section: "", created: 1, updatedAt: 1, deleted: false }] });
    const start = at("Chapter 3");
    await part.act(() => page.scroll(200 + start + 400));
    await part.run("contents");
    expect(titles()).toEqual(["Chapter 1: The harbour", "Chapter 2: A letter", "Chapter 3: The long road", "Chapter 4: Night", "Chapter 5: The harbour"]);
    expect(rows().map((b) => b.dataset.state)).toEqual(["behind", "behind", "here", "ahead", "ahead"]);
    expect(document.querySelector("[aria-current=location]")!.textContent).toContain("You’re here");
    expect(rows()[0].textContent).toContain("1 highlight");
    expect(rows()[3].querySelector(".nv-min")!.textContent).toBe("1 min");
    expect(sheet()!.textContent).toMatch(/About (a minute|\d+ minutes) left/);
    expect(document.activeElement).toBe(rows()[2]);
  });

  it("goes to a section, closes, and leaves a way back", async () => {
    await open({ html: chapters(6) });
    await part.act(() => page.scroll(500));
    await part.run("contents");
    await part.press("Chapter 5");
    expect(sheet()).toBeNull();
    expect(page.seen(at("Chapter 5"))).toBe(88);
    await part.press("Back to where you were");
    // To the line, not to the pixel.
    expect(Math.abs(page.y - 500)).toBeLessThan(10);
    expect(part.button("Back to where you were")).toBeNull();
  });

  it("lists small headings inside their section, and a text with only small ones", async () => {
    await open({ html: "<h2>One</h2><p>Aaa.</p><h3>Small</h3><p>Bbb.</p><h2>Two</h2><p>Ccc.</p>" });
    await part.run("contents");
    expect(rows().map((b) => `${b.dataset.level} ${b.querySelector("b")!.textContent}`)).toEqual(["1 One", "2 Small", "1 Two"]);
    await part.close();
    await open({ html: "<h3>Dough</h3><p>Mix it well.</p><h3>Baking</h3><p>Bake it.</p>" });
    await part.run("contents");
    expect(titles()).toEqual(["Dough", "Baking"]);
  });

  it("is kind about a text without headings: progress, a bookmark and a search", async () => {
    await open({ html: "<p>Only one paragraph, and nothing else.</p>" });
    await part.run("contents");
    expect(rows()).toHaveLength(0);
    expect(sheet()!.textContent).toContain("This text has no headings");
    expect(document.activeElement).toBe(part.button("Bookmark this place"));
    await part.press("Search the text");
    expect(sheet()).toBeNull();
  });

  it("opens a book of 60 chapters quickly and finds one by a word", async () => {
    await open({ html: chapters(60, 4) });
    await part.run("contents");
    expect(rows()).toHaveLength(60);
    const field = document.querySelector<HTMLInputElement>("input[type=search]")!;
    await part.act(() => typeInto(field, "47 the long"));
    expect(titles()).toEqual(["Chapter 47: The long road"]);
    await part.act(() => typeInto(field, "dragons"));
    expect(sheet()!.textContent).toContain("No section has “dragons” in its title.");
    // Esc takes the words away first, then the sheet.
    await part.act(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(rows()).toHaveLength(60);
    await part.act(() => typeInto(field, "chapter 58"));
    await part.act(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(sheet()).toBeNull();
    expect(page.seen(at("Chapter 58"))).toBe(88);
  });

  it("goes from entry to entry with the arrow keys", async () => {
    await open({ html: chapters(4) });
    await part.run("contents");
    const key = (k: string) => part.act(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
    await key("ArrowDown"); await key("ArrowDown");
    expect(document.activeElement).toBe(rows()[2]);
    await key("End");
    expect(document.activeElement).toBe(rows()[3]);
    await key("Home"); await key("ArrowUp");
    expect(document.activeElement).toBe(rows()[0]);
  });

  it("gives the focus back to the ⋯ button when it was opened from the menu", async () => {
    const Menu = () => {
      const [on, setOn] = useState(false);
      return <><button type="button" onClick={() => setOn(true)}>More</button>{on && <ReaderMenu doc={part.r.doc} articleText={() => ""} toast={() => {}} onClose={() => setOn(false)} groups={[[{ label: "Contents", icon: "list", run: () => part.r.run("contents") }]]} />}</>;
    };
    await open({ html: chapters(4) }, <><Menu /><Navigation /></>);
    part.button("More")!.focus();
    await part.press("More");
    await part.press("Contents");
    expect(document.activeElement).toBe(rows()[0]);
    await part.press("Close");
    expect(document.activeElement).toBe(part.button("More"));
  });

  it("offers the file on this device in the ⋯ menu", async () => {
    const Menu = () => <ReaderMenu doc={part.r.doc} articleText={() => ""} toast={() => {}} onClose={() => {}} groups={[]} />;
    await open({ html: chapters(1) }, <Menu />);
    expect(part.button("Open the original file")).toBeFalsy();
    await part.act(() => putFile({ docId: part.r.doc.id, name: "a.pdf", type: "application/pdf", blob: new Blob(["x"]) }));
    await vi.waitFor(async () => { await part.act(() => {}); expect(part.button("Open the original file")).toBeTruthy(); });
  });

  it("opens and closes with the same key", async () => {
    await open();
    await part.run("contents");
    expect(sheet()).not.toBeNull();
    await part.run("contents");
    expect(sheet()).toBeNull();
  });
});

describe("Studio’s drawer", () => {
  let docked = false;
  function Drawer() {
    const [on, setOn] = useState(false);
    return <><button type="button">Rail</button><ContentsDrawer open={on} docked={docked} onOpen={setOn} /><Navigation /></>;
  }
  const drawer = () => document.querySelector<HTMLElement>("aside.toc")!;
  const away = () => drawer().hasAttribute("inert");
  afterEach(() => { docked = false; delete document.documentElement.dataset.focus; });

  it("opens with the list in it, goes to a section and closes", async () => {
    await open({ html: chapters(5), look: "studio" }, <Drawer />);
    expect(away()).toBe(true);
    expect(rows()).toHaveLength(0);
    await part.run("contents");
    expect(drawer().className).toContain("is-open");
    expect(document.activeElement).toBe(rows()[0]);
    await part.press("Chapter 4");
    expect(away()).toBe(true);
    expect(page.seen(at("Chapter 4"))).toBe(88);
  });
  it("closes with Esc and gives the focus back", async () => {
    await open({ html: chapters(5), look: "studio" }, <Drawer />);
    part.button("Rail")!.focus();
    await part.run("contents");
    await part.act(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(away()).toBe(true);
    expect(document.activeElement).toBe(part.button("Rail"));
  });
  it("stays when it is a pane, follows the reading, and the key goes into it", async () => {
    docked = true;
    await open({ html: chapters(5), look: "studio" }, <Drawer />);
    expect(part.button("Close")).toBeNull();
    await part.act(() => page.scroll(200 + at("Chapter 4") + 300));
    await part.act(() => settle(200));
    expect(rows().map((b) => b.dataset.state)).toEqual(["behind", "behind", "behind", "here", "ahead"]);
    await part.run("contents");
    expect(document.activeElement).toBe(rows()[3]);
    await part.press("Chapter 2");
    expect(away()).toBe(false);
    await part.act(() => settle(200));
    expect(rows()[1].dataset.state).toBe("here");
  });
  it("is a sheet in focus mode, where the pane is out of sight", async () => {
    docked = true;
    await open({ html: chapters(5), look: "studio" }, <Drawer />);
    document.documentElement.dataset.focus = "on";
    await part.run("contents");
    expect(sheet()).not.toBeNull();
  });
});

describe("bookmarks", () => {
  it("puts one on the paragraph being read, and takes it away at the same place", async () => {
    await open();
    const words = "Working memory is the other half of the story. It holds only a few ideas at once, perhaps", offset = at(words);
    await part.run("bookmark", { offset: offset + 60 });
    expect(await marks()).toEqual([[offset, words, "What attention does"]]);
    expect(lastToast().msg).toBe("Bookmarked");
    await part.run("bookmark", { offset: offset + 5 });
    expect(await marks()).toEqual([]);
    expect(lastToast().msg).toBe("Bookmark removed");
  });
  it("can be undone both ways, and a removed one comes back with its name", async () => {
    await open();
    await part.run("bookmark", { offset: 5 });
    await part.act(() => lastToast().action!.run());
    expect(await marks()).toEqual([]);
    await part.run("bookmark", { offset: 5 });
    await part.run("contents");
    await part.press(/^Name or remove the bookmark/);
    const field = document.querySelector<HTMLInputElement>(".nv-form input")!;
    expect(document.activeElement).toBe(field);
    await part.act(() => typeInto(field, "  Start here  "));
    await part.press("Save");
    expect((await listBookmarks("d1"))[0].note).toBe("Start here");
    expect(document.querySelector(".nv-marks b")!.textContent).toBe("Start here");
    await part.press(/^Name or remove the bookmark/);
    await part.press("Remove");
    expect(await marks()).toEqual([]);
    expect(document.querySelector(".nv-marks")).toBeNull();
    await part.act(() => lastToast().action!.run());
    expect((await listBookmarks("d1"))[0].note).toBe("Start here");
    expect(document.querySelector(".nv-marks b")!.textContent).toBe("Start here");
  });
  it("puts one on and takes it away again for two quick presses", async () => {
    await open();
    await part.act(() => { part.r.run("bookmark", { offset: 5 }); part.r.run("bookmark", { offset: 5 }); });
    await part.act(() => settle(60));
    expect(await marks()).toEqual([]);
    expect(part.toasts.map((t) => t.msg)).toEqual(["Bookmarked", "Bookmark removed"]);
  });
  it("marks the selected words’ paragraph, and what someone is looking at otherwise", async () => {
    await open({ html: chapters(4) });
    await part.act(() => page.scroll(200 + at("Chapter 3") + 100));
    await part.run("bookmark");
    const [[offset, , section]] = await marks() as [number, string, string][];
    expect(section).toBe("Chapter 3: The long road");
    // About a third of the way down the window, or a little lower.
    expect(page.seen(offset)).toBeGreaterThan(-300);
    expect(page.seen(offset)).toBeLessThan(500);
    // A line or two further on, the same key still means this bookmark.
    await part.act(() => page.scroll(page.y + 30));
    await part.run("bookmark");
    expect(await marks()).toEqual([]);
    selectWords(part.page, "A letter");
    await part.run("bookmark");
    expect((await marks())[0][1]).toBe("Chapter 2: A letter");
  });
  it("marks the sentence in a paragraph that fills the window, and the paragraph when it doesn’t", async () => {
    const long = Array.from({ length: 12 }, (_, i) => `This is sentence number ${i + 1} of one long paragraph.`).join(" ");
    await open({ html: `<p>${long}</p>` });
    await part.run("bookmark", { offset: at("number 9") });
    expect((await marks())[0].slice(0, 2)).toEqual([at("This is sentence number 9 "), "This is sentence number 9 of one long paragraph."]);
    // The same words in small print take less room: now that bookmark is in the paragraph being read.
    layOut(part.api, { perLetter: 0.4 });
    await part.run("bookmark", { offset: at("number 3") });
    expect(await marks()).toEqual([]);
    await part.run("bookmark", { offset: at("number 3") });
    expect((await marks())[0][0]).toBe(0);
  });
  it("lists them on top, goes there, and finds the place again when the text has changed", async () => {
    await open();
    await part.run("bookmark", { offset: at("Testing yourself") });
    await part.close();
    await open({ html: `<p>${"A new beginning was added here. ".repeat(60)}</p>${chapters(3)}<p>Testing yourself is the strongest of these habits. Psychologists call this the testing effect.</p>` });
    await part.run("contents");
    const row = document.querySelector<HTMLElement>(".nv-marks .nv-go")!;
    expect(row.textContent).toContain("Testing yourself is the strongest");
    await part.act(() => row.click());
    expect(sheet()).toBeNull();
    expect(page.seen(at("Testing yourself"))).toBeGreaterThan(0);
    expect(page.seen(at("Testing yourself"))).toBeLessThan(800);
  });
  it("shows a few of many, and all when asked", async () => {
    await open({ html: chapters(8) });
    for (let i = 1; i <= 7; i++) await part.run("bookmark", { offset: at(`Chapter ${i}`) });
    await part.run("contents");
    expect(document.querySelectorAll(".nv-marks li")).toHaveLength(3);
    await part.press("Show all 7 bookmarks");
    expect(document.querySelectorAll(".nv-marks li")).toHaveLength(7);
  });
  it("draws a mark in the margin without touching the article", async () => {
    await open();
    const before = part.api.root.innerHTML;
    await part.run("bookmark", { offset: at("Working memory") });
    await settle(30);
    const spot = document.querySelector<HTMLElement>(".nv-layer .nv-spot")!;
    expect(spot).not.toBeNull();
    expect(part.api.root.contains(spot)).toBe(false);
    expect(part.api.root.innerHTML).toBe(before);
    await part.run("bookmark", { offset: at("Working memory") });
    await part.act(() => settle(30));
    expect(document.querySelector(".nv-layer")).toBeNull();
  });
  it("says so when it can’t be saved", async () => {
    await open();
    const { ReaderDB } = await import("../../lib/db");
    const put = vi.spyOn(ReaderDB.prototype, "transaction").mockRejectedValue(new Error("no room"));
    await part.run("bookmark", { offset: 5 });
    put.mockRestore();
    expect(lastToast().msg).toBe("Couldn’t save the bookmark. Try again.");
    await part.run("bookmark", { offset: 5 });
    expect(await marks()).toHaveLength(1);
  });
});

describe("section by section", () => {
  it("goes on and back, and says so at the ends", async () => {
    await open({ html: chapters(3) });
    await part.run("next-section");
    expect(page.seen(at("Chapter 2"))).toBe(88);
    await part.run("next-section");
    expect(part.toasts).toEqual([]);
    await part.run("next-section");
    expect(lastToast().msg).toBe("This is the last section");
    for (let i = 0; i < 3; i++) await part.run("previous-section");
    expect(lastToast().msg).toBe("You’re at the beginning");
  });
  it("takes the voice along while something is read aloud", async () => {
    await open({ html: chapters(3) });
    const { narrator } = part.api, quiet = narrator.state(), said: number[] = [];
    vi.spyOn(narrator, "state").mockReturnValue({ ...quiet, playing: true });
    vi.spyOn(narrator, "playAt").mockImplementation((offset) => { said.push(offset); });
    await part.run("next-section");
    expect(said).toEqual([at("Chapter 2")]);
    vi.restoreAllMocks();
    await part.run("next-section");
    expect(said).toHaveLength(1);
  });
  it("says when a text has no sections", async () => {
    await open({ html: "<p>One.</p><p>Two.</p>" });
    await part.run("next-section");
    expect(lastToast().msg).toBe("This text has no sections to step through");
  });
});

describe("the way back", () => {
  const pill = () => part.button("Back to where you were");
  it("tells the engine when someone stays where they jumped to, so that this becomes their place", async () => {
    await open({ html: `<p>A claim.<a href="#rd-f1">1</a></p>${chapters(4)}<p id="rd-f1">1. The source of the claim.</p>` });
    const settled = vi.spyOn(part.api, "settled"), stay = vi.spyOn(part.api, "stay");
    await part.act(() => followLink(part.api, "rd-f1"));
    expect(settled).not.toHaveBeenCalled();
    await part.press("Stay here");
    expect(stay).toHaveBeenCalled();
    expect(settled).toHaveBeenCalled();
  });

  it("shows after a link in the text, and × puts it away", async () => {
    await open({ html: `<p>A claim.<a href="#rd-f1">1</a></p>${chapters(4)}<p id="rd-f1">1. The source of the claim.</p>` });
    await part.act(() => followLink(part.api, "rd-f1"));
    expect(page.y).toBeGreaterThan(1000);
    expect(pill()).not.toBeNull();
    await part.press("Stay here");
    expect(pill()).toBeNull();
    expect(page.y).toBeGreaterThan(1000);
  });
  it("doesn’t show for a link to something close by", async () => {
    await open({ html: `<p>A claim.<a href="#rd-f1">1</a></p><p id="rd-f1">1. The source of the claim.</p>${chapters(4)}` });
    await part.act(() => followLink(part.api, "rd-f1"));
    expect(pill()).toBeNull();
  });
  it("goes by itself when someone reads on in the new place", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 20 });
    await open({ html: chapters(6) });
    await part.act(() => part.api.leave());
    await part.act(() => page.scroll(3000));
    expect(pill()).not.toBeNull();
    await part.act(() => { window.dispatchEvent(new Event("pointermove")); vi.advanceTimersByTime(20_000); });
    expect(pill()).not.toBeNull();
    await part.act(() => { window.dispatchEvent(new Event("pointermove")); vi.advanceTimersByTime(20_000); });
    expect(pill()).toBeNull();
  });
  it("stays while a place further on is still being kept", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 20 });
    await open({ html: chapters(6) });
    vi.spyOn(part.api, "placeHeld").mockReturnValue(true);
    await part.act(() => part.api.leave());
    await part.act(() => page.scroll(3000));
    for (let i = 0; i < 3; i++) await part.act(() => { window.dispatchEvent(new Event("pointermove")); vi.advanceTimersByTime(20_000); });
    expect(pill()).not.toBeNull();
  });
  it("goes when someone scrolls back by themselves", async () => {
    await open({ html: chapters(6) });
    await part.act(() => page.scroll(1500));
    await part.act(() => part.api.leave());
    await part.act(() => page.scroll(4000));
    expect(pill()).not.toBeNull();
    await part.act(() => page.scroll(1520));
    expect(pill()).toBeNull();
  });
  it("gives up quietly on a link that leads nowhere", async () => {
    await open();
    await part.act(() => followLink(part.api, "rd-nothing"));
    await part.act(() => followLink(null, "rd-nothing"));
    expect(page.y).toBe(0);
  });
});

it("lets someone leave the item while all of it is on screen", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  await open({ html: chapters(6) });
  await part.run("bookmark", { offset: at("Chapter 2") });
  await part.act(() => part.api.leave());
  await part.act(() => page.scroll(3000));
  await part.run("contents");
  await part.close();
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

describe("the list of shortcuts", () => {
  const Taken = () => { useCommand("listen", () => {}); useCommand("mark", () => {}); useCommand("next", () => {}); return null; };
  const lines = () => [...document.querySelectorAll(".nv-keys dl > div")].map((d) => `${d.querySelector("dt")!.firstChild!.textContent}: ${d.querySelector("kbd")!.textContent}`);
  it("lists the keys in force for what works, and leads to Settings", async () => {
    await open({ settings: { keys: { bookmark: "v", contents: "" } } }, <><Taken /><Navigation /></>);
    await part.run("shortcuts");
    expect(sheet()!.querySelector("h2")!.textContent).toBe("Keyboard shortcuts");
    expect(lines()).toContain("Bookmark this place: V");
    expect(lines()).toContain("Next sentence or phrase: J");
    expect(lines()).toContain("Highlight in one of your colours: 1 – 6");
    // No key, and nothing that does it.
    expect(lines().join()).not.toMatch(/Contents|Speed reading|Explain it back/);
    expect(part.button("Change these in Settings")!.getAttribute("href")).toBe("#/settings?section=shortcuts");
  });
  it("starts with the gestures on a phone", async () => {
    await open({ settings: { gestures: { "swipe-left": "", "double-tap": "bookmark" } } }, <><Taken /><Navigation /></>);
    window.matchMedia = ((q: string) => ({ matches: /coarse/.test(q), addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    await part.run("shortcuts");
    expect(sheet()!.querySelector("h2")!.textContent).toBe("Gestures and keys");
    expect(lines().slice(0, 3)).toEqual(["Select words: Press and hold", "Open a highlight: Tap it", "Bookmark this place: Double tap"]);
    // Nothing takes `rescue` or `previous` here, and swiping left is off.
    expect(lines().slice(0, 4).join()).not.toMatch(/two fingers|Swipe/);
  });
});
