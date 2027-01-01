// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { InDock } from "./dock";
import { justRead, passageHere, readSoFar, sectionHere, selected } from "./passage";
import { useCommand, useCommands, usePassageAction, useReader, useReaderEvent } from "./reader";
import { Full, Seg, Sheet, Slide, Toggle } from "./sheet";
import { selectWords, showPart, typeInto, type Shown } from "./test-reader";

let s: Shown | null = null;
afterEach(async () => { await s?.close(); s = null; });
const key = (el: Element | null, k: string, shiftKey = false) => el!.dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true, cancelable: true }));

function Demo({ onClose }: { onClose?(): void }) {
  const r = useReader();
  useCommand("ways", () => r.setSheet(r.sheet === "ways" ? null : "ways"));
  return (
    <>
      <Sheet id="ways" title="Ways to read" lead="Try one." onClose={onClose}>
        <Toggle name="Spotlight" about="Dims the rest" on={r.settings.modes.spotlight} onChange={(spotlight) => r.onSettings({ modes: { ...r.settings.modes, spotlight } })} />
        <Seg name="Highlight" value={r.settings.modes.guide} options={[["off", "Off"], ["sentence", "Sentence"]]} onPick={(guide) => r.onSettings({ modes: { ...r.settings.modes, guide } })} />
        <Slide name="Words" min={3} max={5} value={r.settings.modes.phrase} show={(v) => `${v} words`} onChange={(phrase) => r.onSettings({ modes: { ...r.settings.modes, phrase } })} />
        <button data-first>First</button>
      </Sheet>
      <Sheet id="rescue" title="What would help?"><p>…</p></Sheet>
    </>
  );
}

describe("a sheet", () => {
  it("opens with its command, takes the focus, and gives it back when it closes", async () => {
    const closed = vi.fn(), before = document.createElement("button");
    document.body.append(before); before.focus();
    s = await showPart(<Demo onClose={closed} />);
    expect(document.querySelector("[role=dialog]")).toBeNull();
    await s.run("ways");
    const box = document.querySelector<HTMLElement>("[role=dialog]")!;
    expect(document.getElementById(box.getAttribute("aria-labelledby")!)?.textContent).toBe("Ways to read");
    expect(document.activeElement?.textContent).toBe("First");
    await s.act(() => key(document.activeElement, "Escape"));
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(document.activeElement).toBe(before);
    expect(closed).toHaveBeenCalledTimes(1);
    before.remove();
  });
  it("keeps Tab inside, and closes on ×, on a press outside, and when another one opens", async () => {
    s = await showPart(<Demo />);
    await s.run("ways");
    await s.act(() => key(document.activeElement, "Tab"));
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Close");
    await s.press("Close");
    await s.run("ways");
    await s.act(() => document.querySelector(".rx-scrim")!.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(s.r.sheet).toBeNull();
    await s.run("ways");
    await s.act(() => s!.r.setSheet("rescue"));
    expect([...document.querySelectorAll("[role=dialog] h2")].map((h) => h.textContent)).toEqual(["What would help?"]);
  });
  it("has controls that say what they are and change the settings", async () => {
    s = await showPart(<Demo />);
    await s.run("ways");
    const spot = document.querySelector("[role=switch]")!;
    expect([spot.getAttribute("aria-checked"), spot.textContent]).toEqual(["false", "SpotlightDims the rest"]);
    await s.press(/^Spotlight/);
    await s.press("Sentence");
    await s.act(() => typeInto(document.querySelector("input[type=range]"), "5"));
    expect(s.r.settings.modes).toMatchObject({ spotlight: true, guide: "sentence", phrase: 5 });
    expect(document.querySelector("input[type=range]")!.getAttribute("aria-valuetext")).toBe("5 words");
    expect(document.querySelector("[aria-pressed=true]")?.textContent).toBe("Sentence");
  });
});

describe("commands", () => {
  it("go to the parts first, the newest one before the others, and to the view itself last", async () => {
    const asked: string[] = [];
    const Part = ({ name, takes }: { name: string; takes: boolean }) => { useCommand("listen", () => { asked.push(name); return takes; }); return null; };
    const View = () => { const { handle } = useReader(); useCommands(handle, { listen: () => { asked.push("view"); } }); return <><Part name="a" takes={false} /><Part name="b" takes={false} /></>; };
    s = await showPart(<View />);
    expect(await s.run("listen")).toBe(true);
    expect(asked).toEqual(["b", "a", "view"]);
  });
  it("don't reach the page while a sheet is open", async () => {
    const heard = vi.fn();
    function Next() { useCommand("next", heard); return null; }
    s = await showPart(<><Demo /><Next /></>);
    await s.act(() => key(s!.page, "j"));
    expect(heard).toHaveBeenCalledTimes(1);
    await s.run("ways");
    await s.act(() => key(document.activeElement, "j"));
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe("a view over the whole window", () => {
  function View() {
    const r = useReader();
    useCommand("sentence", () => r.setSheet("sentence"));
    return <Full id="sentence" title="One sentence at a time" onKey={(e) => { if (e.key === "ArrowRight") { r.emit("helped", { kind: "right" }); return true; } }}><button>Next</button></Full>;
  }
  it("gets the keys first, and Esc closes it", async () => {
    const got = vi.fn();
    function Listen() { useReaderEvent("helped", got); return null; }
    s = await showPart(<><View /><Listen /></>);
    await s.run("sentence");
    const box = document.querySelector("[role=dialog]");
    expect(box?.getAttribute("aria-label")).toBe("One sentence at a time");
    await s.act(() => key(box, "ArrowRight"));
    expect(got).toHaveBeenCalledWith({ kind: "right" });
    await s.act(() => key(box, "Escape"));
    expect(s.r.sheet).toBeNull();
  });
  it("stays under a sheet opened from it, and is back when that closes", async () => {
    s = await showPart(<><View /><Demo /></>);
    await s.run("sentence");
    await s.run("ways");
    expect([s.r.window, s.r.sheet]).toEqual(["sentence", "ways"]);
    expect(document.querySelectorAll("[role=dialog]")).toHaveLength(2);
    await s.act(() => key(document.activeElement, "Escape"));
    expect([s.r.window, s.r.sheet]).toEqual(["sentence", "sentence"]);
    await s.act(() => key(document.querySelector("[role=dialog]"), "Escape"));
    expect([s.r.window, s.r.sheet]).toEqual([null, null]);
  });
});

describe("bars and offers", () => {
  it("stacks bars in one fixed order, whichever part comes first", async () => {
    s = await showPart(<><InDock place="guide"><i>guide</i></InDock><InDock place="back"><i>back</i></InDock></>);
    const items = [...document.querySelectorAll<HTMLElement>(".rx-dock-item")];
    expect(items.map((x) => [x.textContent, x.style.order])).toEqual([["guide", "6"], ["back", "2"]]);
  });
  it("shows one offer at a time, the most important first, and never over a sheet", async () => {
    const run = vi.fn(), no = vi.fn();
    s = await showPart(<Demo />);
    await s.act(() => { s!.r.offer({ id: "a", text: "First", actions: [{ label: "Yes", run }], onDismiss: no }); s!.r.offer({ id: "b", text: "Second", priority: 2, actions: [{ label: "Stop here", run }] }); });
    const shown = () => [...document.querySelectorAll(".rx-offer b")].map((x) => x.textContent);
    expect(shown()).toEqual(["Second"]);
    await s.run("ways");
    expect(shown()).toEqual([]);
    await s.run("ways");
    await s.press("Stop here");
    expect(run).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual(["First"]);
    await s.press("Not now");
    expect(no).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual([]);
  });
  it("takes an offer away when its time is up", async () => {
    const no = vi.fn();
    s = await showPart(<Demo />);
    await s.act(() => s!.r.offer({ id: "a", text: "Soon gone", seconds: 0.1, actions: [], onDismiss: no }));
    await s.act(() => new Promise((r) => setTimeout(r, 150)));
    expect(document.querySelector(".rx-offer")).toBeNull();
    expect(no).toHaveBeenCalledTimes(1);
  });
});

describe("buttons for selected words", () => {
  function Two({ on }: { on: boolean }) {
    const r = useReader();
    usePassageAction({ id: "explain", label: "Explain", icon: "bulb", run: (a) => r.emit("helped", { kind: a.text }) }, 2);
    usePassageAction(on ? { id: "card", label: "Flashcard", icon: "cards", run: () => {} } : null, 1);
    return null;
  }
  it("come from several parts, in order, and work as commands", async () => {
    const got = vi.fn();
    function Listen() { useReaderEvent("helped", got); return null; }
    s = await showPart(<><Two on /><Listen /></>);
    expect([...document.querySelectorAll('[data-extra="main"] button')].map((b) => b.textContent)).toEqual(["Flashcard", "Explain"]);
    selectWords(s.page, "a spotlight");
    await s.run("explain");
    expect(got).toHaveBeenCalledWith({ kind: "a spotlight" });
  });
});

describe("“this part”", () => {
  it("is the words given, else the ones selected, else the paragraph being read", async () => {
    s = await showPart(<Demo />);
    const r = s.r, text = s.api.text(), at = text.indexOf("Working memory");
    expect(passageHere(r, { offset: at, end: at + 14 })?.text).toBe("Working memory");
    expect(passageHere(r)?.text).toMatch(/^Everyone loses/);
    expect(passageHere(r, { offset: at + 3 })).toMatchObject({ section: "What attention does", text: "Working memory is the other half of the story. It holds only a few ideas at once, perhaps four." });
    expect(passageHere(r, { offset: at + 3 }, "sentence")?.text).toBe("Working memory is the other half of the story.");
    selectWords(s.page, "strongest");
    expect(selected(s.api)?.text).toBe("strongest");
    expect(passageHere(r)?.section).toBe("What helps");
  });
  it("knows the section, what was just read, and how far reading got", async () => {
    s = await showPart(<Demo />);
    const text = s.api.text(), at = text.indexOf("Working memory") + 5;
    expect(sectionHere(s.r, at)?.title).toBe("What attention does");
    const just = justRead(s.r, 700, at)!;
    expect(just.text.startsWith("What attention does")).toBe(true);
    expect(just.text.endsWith("perhaps four.")).toBe(true);
    expect(justRead(s.r, 12, at)!.text).toMatch(/^Working memory/);
    expect(text.slice(0, readSoFar(s.r))).toMatch(/stayed with you\.\s*$/);
  });
});
