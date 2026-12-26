// @vitest-environment jsdom
import "fake-indexeddb/auto";
// The map's screen: the biggest ideas as words, one idea with what belongs to it, and renaming and hiding it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ai from "../../lib/ai";
import { db, setCurrentUser } from "../../lib/db";
import { editIdea, readMap } from "../../lib/conceptStore";
import { saveDoc, updateDoc } from "../../lib/repo";
import { cleanup, click, render, type as write } from "../test-utils";
import { parseHash } from "../router";
import { ItemIdeas } from "./ItemIdeas";
import { openLinkMenu, watchLinkFields } from "./linkMenu";
import MapScreen from "./MapScreen";

afterEach(() => { cleanup(); vi.restoreAllMocks(); document.body.replaceChildren(); });
beforeEach(() => { setCurrentUser(`screen-${crypto.randomUUID()}`); localStorage.clear(); location.hash = ""; });
const save = (id: string, tags: string[], over: { noAi?: boolean; kind?: "book"; text?: string; html?: string } = {}) => saveDoc({ id, kind: "article", title: `Title ${id}`, author: "", siteName: "", url: "", sourceKey: `t:${id}`, html: `<p>About ${tags.join(" and ")}.</p>`, text: `About ${tags.join(" and ")}.`, words: 3, leadImage: "", published: "", summary: "", genre: "", tags, userSet: {}, previewOnly: false, extractor: "test", ...over });
const show = async (hash: string) => ({ container: await render(<MapScreen route={parseHash(hash)} />) });
const until = async (find: () => unknown) => { for (let i = 0; i < 100 && !find(); i++) await new Promise((r) => setTimeout(r, 20)); expect(find()).toBeTruthy(); };
const button = (el: ParentNode, name: string) => [...el.querySelectorAll("button")].find((b) => b.textContent === name)!;

describe("the map", () => {
  it("says what to do when there is nothing yet", async () => {
    const { container } = await show("#/map");
    await until(() => container.textContent!.includes("Nothing to map yet"));
  });
  it("shows the biggest ideas as words, then one with what belongs to it", async () => {
    await save("a", ["memory"]); await save("b", ["memory", "sleep"]);
    const { container } = await show("#/map");
    await until(() => container.querySelector(".map-themes li"));
    expect(container.querySelector(".map-themes a")!.textContent).toBe("memory2 items");
    const one = await show("#/map?c=memory");
    await until(() => one.container.querySelector("h1")?.textContent === "memory" && one.container.querySelector(".map-list q"));
    expect(one.container.querySelector<HTMLAnchorElement>(".map-acts a.primary")!.getAttribute("href")).toContain("explore?ask=What+have+I+read+about+memory");
    await click(button(one.container, "Picture"));
    expect([...one.container.querySelectorAll(".map-picture a b")].map((x) => x.textContent)).toEqual(expect.arrayContaining(["Title a", "Title b"]));
  });
  it("doesn’t offer to ask about an idea that only kept-away items have", async () => {
    await save("a", ["private"], { noAi: true });
    const { container } = await show("#/map?c=private");
    await until(() => container.querySelector("h1")?.textContent === "private");
    expect(container.textContent).not.toContain("Ask about this");
  });
  it("renames an idea", async () => {
    await save("a", ["memory"]);
    const { container } = await show("#/map?c=memory");
    await until(() => container.querySelector("details input"));
    await write(container.querySelector("details input")!, "Remembering");
    await click(button(container, "Rename"));
    await until(() => container.querySelector("h1")?.textContent === "Remembering");
  });
});

describe("an idea that was joined or renamed", () => {
  it("is still found under its old address", async () => {
    await save("a", ["focus"]); await save("b", ["attention"]);
    await editIdea("focus", { into: "attention" });
    const { container } = await show("#/map?c=focus");
    await until(() => container.querySelector("h1")?.textContent === "attention");
  });
  it("can be taken out again where two devices joined each the other way", async () => {
    await save("a", ["focus"]); await save("b", ["attention"]);
    await editIdea("focus", { into: "attention" }); await editIdea("attention", { into: "focus" });
    const { container } = await show("#/map?c=attention");
    await until(() => button(container, "Separate it"));
    await click(button(container, "Separate it"));
    await until(() => !button(container, "Separate it"));
    expect((await readMap()).graph.ideas.size).toBe(2);
  });
  it("offers to join when the new name is that of another idea", async () => {
    await save("a", ["focus"]); await save("b", ["attention"]);
    const { container } = await show("#/map?c=focus");
    await until(() => container.querySelector("details input"));
    await write(container.querySelector("details input")!, "Attention");
    await click(button(container, "Rename"));
    expect(container.textContent).toContain("There is already an idea with that name");
    expect((await readMap()).graph.ideas.get("focus")!.name).toBe("focus");
    await click(button(container, "Join them"));
    await vi.waitFor(async () => expect([...(await readMap()).graph.ideas.keys()]).toEqual(["attention"]));
  });
});

const withAi = () => vi.spyOn(ai, "useAiSettings").mockReturnValue({ enabled: true, engine: "openai", model: "quick", effort: "auto", country: "", share: "all", sort: false, available: true });

describe("finding ideas with AI", () => {
  const find = (el: ParentNode) => [...el.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Find the ideas"))!;
  it("counts only what will be asked, and goes past what turns out to have nothing to send", async () => {
    withAi();
    const asked = vi.spyOn(ai, "askData").mockResolvedValue({ data: { concepts: [], links: [] }, by: "Model" });
    await save("article", ["x"]);
    for (let i = 0; i < 3; i++) await save(`unread${i}`, ["x"], { kind: "book" });
    // Begun by so little that nothing of it counts as read.
    for (let i = 0; i < 12; i++) { await save(`barely${i}`, ["x"], { kind: "book" }); await updateDoc(`barely${i}`, { progress: 0.0001 }); }
    const { container } = await show("#/map");
    await until(() => find(container)?.textContent === "Find the ideas in 12 items: uses about 12 answers");
    await click(find(container));
    await until(() => asked.mock.calls.length === 1);
  });
  it("stays open with what went wrong when a run ends", async () => {
    withAi();
    vi.spyOn(ai, "askData").mockRejectedValue(new Error("The AI couldn’t answer."));
    await save("a", ["memory"]);
    const { container } = await show("#/map");
    await until(() => find(container));
    const section = find(container).closest("details")!;
    await click(find(container));
    await until(() => section.querySelector("[role=alert]"));
    expect(section.open).toBe(true);
  });
  it("offers to look again at a story that has been read further", async () => {
    withAi();
    const asked = vi.spyOn(ai, "askData").mockResolvedValue({ data: { concepts: [], links: [] }, by: "Model" });
    await save("s", ["x"], { kind: "book", text: "One line.\nAnother line.\nThe last line.", html: "<p>One line.</p><p>Another line.</p><p>The last line.</p>" });
    await updateDoc("s", { progress: 0.05 });
    const doc = (await db().docs.get("s"))!;
    const el = await render(<ItemIdeas doc={doc} />);
    const named = (name: string) => () => button(el, name);
    await until(named("Find its ideas with AI"));
    await click(button(el, "Find its ideas with AI"));
    await until(() => asked.mock.calls.length === 1 && !button(el, "Find its ideas with AI"));
    await updateDoc("s", { done: true });
    await until(named("Look again with AI"));
    await click(button(el, "Look again with AI"));
    await until(() => asked.mock.calls.length === 2 && !button(el, "Look again with AI"));
  });
});

describe("the list of links", () => {
  const at = { x: 0, top: 0, bottom: 0 };
  const said = () => document.querySelector("[role=status]")?.textContent ?? "";
  it("tells a screen reader that it is there and what Enter will put in", async () => {
    await save("a", ["memory"]); await save("b", ["memory"]);
    const field = document.body.appendChild(document.createElement("textarea"));
    const menu = openLinkMenu(field, () => {}, () => {});
    menu.update("Title", at);
    await until(() => said().includes("1 of 2"));
    expect(field.getAttribute("aria-autocomplete")).toBe("list");
    expect(document.getElementById(field.getAttribute("aria-controls")!)!.getAttribute("role")).toBe("listbox");
    const chosen = () => document.getElementById(field.getAttribute("aria-activedescendant")!)!;
    expect(chosen().getAttribute("aria-selected")).toBe("true");
    const first = chosen().id;
    menu.key(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    expect(chosen().id).not.toBe(first);
    expect(said()).toContain("2 of 2");
    menu.close();
    expect([...field.attributes].map((a) => a.name)).toEqual([]);
    expect(document.querySelector("[role=status]")).toBeNull();
  });
  it("writes a title with brackets as it will be read, for the highlight whose note it is", async () => {
    await save("a", []); await updateDoc("a", { title: "Attention [second edition]" });
    const field = document.body.appendChild(document.createElement("textarea"));
    field.setAttribute("data-wiki", "h1");
    const off = watchLinkFields();
    field.value = "[[Atten"; field.setSelectionRange(7, 7); field.dispatchEvent(new Event("input", { bubbles: true }));
    await until(() => document.querySelector(".link-menu [role=option]"));
    document.querySelector<HTMLElement>(".link-menu [role=option]")!.click();
    expect(field.value).toBe("[[Attention second edition]]");
    await vi.waitFor(async () => expect((await db().kept.toArray()).map((r) => r.key).filter((k) => k.startsWith("link:h1:"))).toHaveLength(1));
    off();
  });
});
