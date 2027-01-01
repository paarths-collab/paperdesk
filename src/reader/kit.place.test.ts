// @vitest-environment jsdom
// The reading place is never lost: only reading moves it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeAttention } from "./attention";
import { create, type CreateOptions, type KitApi } from "./kit";
import { installDomStubs, removeHighlightAPI } from "./test-env";
import { clearLayout, layOut } from "./modes/test-layout";

const para = (n: number) => `<p>Paragraph ${n}. ${"The gardener walked home along the canal. ".repeat(4)}</p>`;
const LONG = Array.from({ length: 30 }, (_, i) => para(i + 1)).join("");

let root: HTMLElement, api: KitApi | null = null;
const onPosition = vi.fn();
function mount(html = LONG, opts: Partial<CreateOptions> = {}) {
  root.innerHTML = html;
  api = create({ root, docId: "doc1", article: { title: "A long evening", author: "Mara" }, onPosition, ...opts });
  return api;
}
const scroll = (to: number) => { window.scrollTo(0, to); };
const rest = () => vi.advanceTimersByTimeAsync(600);
const key = (name: string) => window.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
const saved = () => onPosition.mock.calls[onPosition.mock.calls.length - 1]?.[0];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  installDomStubs();
  onPosition.mockReset();
  document.body.innerHTML = "";
  root = document.createElement("article");
  document.body.append(root);
});
afterEach(() => {
  api?.destroy();
  api = null;
  removeHighlightAPI();
  clearLayout();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("what moves the saved place", () => {
  it("Tab only brings a button into view: nothing is saved, and there is a way back", async () => {
    const a = mount(), page = layOut(a), trail = vi.fn();
    a.on("trail", trail);
    page.scroll(600); await rest();
    expect(onPosition).toHaveBeenCalledTimes(1);
    key("Tab"); scroll(3000); await rest();
    window.dispatchEvent(new Event("pagehide"));
    expect(onPosition).toHaveBeenCalledTimes(1);
    expect(trail).toHaveBeenLastCalledWith(expect.objectContaining({ back: 1 }));
    window.dispatchEvent(new Event("wheel")); scroll(3100); await rest(); // reading on there, but just arrived
    expect(onPosition).toHaveBeenCalledTimes(1);
  });

  // A guide, a switch or a screen reader can move the page on with no key, wheel or touch.
  it("Tab does not stop the saving: what moves the page a moment later is saved, with its share", async () => {
    const a = mount(), page = layOut(a);
    page.scroll(600); await rest();
    const was = saved();
    key("Tab"); await rest();
    page.scroll(900); await rest();
    expect(saved().offset).toBeGreaterThan(was.offset);
    expect(saved().progress).toBeGreaterThan(was.progress);
  });

  // (The way back leaves by itself after half a minute, and says the person has settled.)
  it("the spot Tab left the page on is not saved by waiting there, until the page moves again", async () => {
    const a = mount(), page = layOut(a);
    page.scroll(600); await rest();
    const was = saved().offset;
    key("Tab"); page.scroll(3000); await rest();
    a.settled(); await rest();
    window.dispatchEvent(new Event("pagehide"));
    expect(saved().offset).toBe(was);
    page.scroll(3200); await rest();
    expect(saved().offset).toBeGreaterThan(was);
  });

  // ("Stay here" says it: the × of the way back.)
  it("the spot Tab left the page on is their place once they say they stay, with its share", async () => {
    const a = mount(), page = layOut(a);
    page.scroll(600); await rest();
    const was = saved();
    key("Tab"); page.scroll(3000); await rest();
    a.stay(); await rest();
    expect(saved().offset).toBeGreaterThan(was.offset);
    expect(saved().progress).toBeGreaterThan(was.progress);
  });

  it("a sentence the person chose is saved even just after Tab", async () => {
    const a = mount(), page = layOut(a);
    page.scroll(600); await rest();
    const at = a.text().indexOf("Paragraph 4.");
    a.markedPlace = () => at;
    key("Tab");
    window.dispatchEvent(new Event("pagehide"));
    expect(saved().offset).toBe(at);
  });

  it("looking something up saves nothing until you settle there", async () => {
    const a = mount(), page = layOut(a);
    page.scroll(600); await rest();
    const was = saved().offset;
    a.goTo(a.text().indexOf("Paragraph 25."));
    await rest();
    window.dispatchEvent(new Event("pagehide"));
    expect(saved().offset).toBe(was);
    a.settled(); await rest();
    expect(saved().offset).toBeGreaterThan(a.text().indexOf("Paragraph 20."));
  });

  it("a note still being typed is saved when the app is put away, and Cancel takes it back", () => {
    const a = mount(); layOut(a);
    a.openNote({ start: 0, end: 9, text: a.text().slice(0, 9), prefix: "", suffix: a.text().slice(9, 40) });
    document.querySelector<HTMLTextAreaElement>(".kit-pop textarea")!.value = "Remember this";
    window.dispatchEvent(new Event("pagehide"));
    window.dispatchEvent(new Event("pagehide"));
    expect(a.highlights.map((h) => h.note)).toEqual(["Remember this"]);
    document.querySelector<HTMLButtonElement>('.kit-pop [data-x="cancel"]')!.click();
    expect(a.highlights).toHaveLength(0);
  });

  it("a text that needs no scrolling counts as read once there has been time to read it", async () => {
    const a = mount("<p>Water the plants on Tuesday. The key is under the mat.</p>"); layOut(a);
    await vi.advanceTimersByTimeAsync(2000);
    expect(onPosition).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(8000);
    expect(saved()).toMatchObject({ progress: 1 });
  });

  it("a long text that was only opened is not begun", async () => {
    const a = mount(); layOut(a);
    await vi.advanceTimersByTimeAsync(20000);
    expect(onPosition).not.toHaveBeenCalled();
  });
});

describe("the part a place is in", () => {
  it.each(["h3", "h4"])("is named by the %s headings when there are no larger ones, as in the contents", (h) => {
    const a = mount(`<p>Before.</p><${h}>The violin</${h}><p>Strings and wood.</p>`);
    expect(a.sections().map((x) => x.title)).toEqual(["Introduction", "The violin"]);
    expect(a.sectionAt(a.text().indexOf("Strings"))).toBe("The violin");
    expect(a.sectionAt(0)).toBe("Introduction");
  });
});

describe("the mark that may be saved as the place", () => {
  it("is not one the page chose by itself", () => {
    const attention = makeAttention({ position: () => ({ offset: 0, snippet: "" }), text: () => "", progress: 0, narrator: { state: () => ({ playing: false }), at: () => null } } as unknown as Parameters<typeof makeAttention>[0]);
    const off = attention.follow(() => 400, () => null);
    expect(attention.exact()).toBe(400);
    expect(attention.chosen()).toBeNull();
    off();
    expect(attention.exact()).toBeNull();
    attention.stop();
  });
});
