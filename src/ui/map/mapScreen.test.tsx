// @vitest-environment jsdom
import "fake-indexeddb/auto";
// The map's screen: the biggest ideas as words, one idea with what belongs to it, and renaming and hiding it.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setCurrentUser } from "../../lib/db";
import { saveDoc } from "../../lib/repo";
import { cleanup, click, render, type as write } from "../test-utils";
import { parseHash } from "../router";
import MapScreen from "./MapScreen";

afterEach(cleanup);
beforeEach(() => { setCurrentUser(`screen-${crypto.randomUUID()}`); localStorage.clear(); location.hash = ""; });
const save = (id: string, tags: string[], over: { noAi?: boolean } = {}) => saveDoc({ id, kind: "article", title: `Title ${id}`, author: "", siteName: "", url: "", sourceKey: `t:${id}`, html: `<p>About ${tags.join(" and ")}.</p>`, text: `About ${tags.join(" and ")}.`, words: 3, leadImage: "", published: "", summary: "", genre: "", tags, userSet: {}, previewOnly: false, extractor: "test", ...over });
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
