// @vitest-environment jsdom
// The small window of the browser extension (extension/popup.*), with the real background behind it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import html from "../../extension/popup.html?raw";
import { fakeBrowser, ID, start, type World } from "./extension-fake";

const DESK = "https://desk.example";
const SEEN = { address: "https://news.example/story", title: "The last boats", type: "text/html", pdf: false, selection: "", paperdesk: false };
const PAGE = { url: SEEN.address, title: SEEN.title, part: "page", html: "<p>Words</p>", plain: false };

let world: World;
/** Opens the popup over a page: what it says about itself, or null where nobody may look. */
async function open({ origin = DESK, seen = SEEN as object | null, address = SEEN.address, before = {} as object } = {}) {
  world = fakeBrowser({ origin, page: seen && ((func: () => unknown) => (/^function lookAtPage/.test(String(func)) ? seen : PAGE)) });
  world.list[0].url = address;
  Object.assign(world.storage.session.values, before);
  await start("background", world);
  await openAgain();
}
async function openAgain() {
  world.leave("popup");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
  await start("popup", world);
  await shows();
}
const view = () => document.querySelector<HTMLElement>("main > section:not([hidden])");
const shows = async (id?: string) => { await vi.waitFor(() => { if (!view() || (id && view()!.id !== id)) throw new Error(`shows ${view()?.id}`); }); return says(); };
/** The words somebody can see now. */
const says = () => { const copy = view()!.cloneNode(true) as HTMLElement; copy.querySelectorAll("[hidden]").forEach((x) => x.remove()); return copy.textContent!.replace(/\s+/g, " ").trim(); };
const press = (label: string) => { const button = [...view()!.querySelectorAll("button")].find((b) => b.textContent!.trim() === label && !b.closest("[hidden]")); if (!button) throw new Error(`no button “${label}” in: ${says()}`); button.click(); };
const type = (text: string) => { document.querySelector<HTMLInputElement>("#address")!.value = text; press("Connect"); };
/** Paperdesk's answer about the page it was given. */
const result = (news: object) => {
  const tab = world.list.at(-1)!, key = new URLSearchParams(tab.url.split("?")[1]).get("key");
  return world.send("bridge", { type: "result", key, news }, { id: ID, frameId: 0, url: tab.url, tab: { id: tab.id } });
};

beforeEach(() => { vi.spyOn(window, "close").mockImplementation(() => {}); vi.stubGlobal("fetch", vi.fn(async () => Response.json({ name: "Paperdesk" }))); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("finding the person’s Paperdesk", () => {
  it("asks for the address once, checks it, and asks the browser for that site only", async () => {
    await open({ origin: "" });
    expect(says()).toMatch(/^Where is your Paperdesk\?/);
    expect(document.activeElement!.id).toBe("address");
    type("http://desk.example");
    expect(says()).toMatch(/starts with https:\/\//);
    expect(world.permissions.request).not.toHaveBeenCalled();
    type("desk.example");
    expect(await shows("ready")).toContain("Saves to desk.example");
    expect(world.permissions.request.mock.calls).toEqual([[{ origins: ["https://desk.example/*"] }]]);
    expect(world.storage.local.values).toEqual({ origin: DESK });
  });

  it("offers the Paperdesk that is open in front", async () => {
    await open({ origin: "", seen: { ...SEEN, address: `${DESK}/#/library`, paperdesk: true }, address: `${DESK}/#/library` });
    expect(says()).toMatch(/^Is this your Paperdesk\? https:\/\/desk\.example Use this Paperdesk/);
    press("Use this Paperdesk");
    expect(await shows("outcome")).toMatch(/^Connected/);
    expect(fetch).not.toHaveBeenCalled(); // the person sees that it is Paperdesk
  });

  it("keeps the connected one unless somebody really wants another: any site can look like a Paperdesk", async () => {
    const other = { seen: { ...SEEN, address: "https://other.example/#/", paperdesk: true }, address: "https://other.example/#/" };
    await open(other);
    expect(says()).toBe("This is another Paperdesk You save to desk.example. This one is at other.example. Keep desk.example Save to other.example from now on");
    expect(document.activeElement!.textContent).toBe("Keep desk.example");
    press("Keep desk.example");
    expect(window.close).toHaveBeenCalled();
    expect(world.permissions.request).not.toHaveBeenCalled();
    expect(world.storage.local.values).toEqual({ origin: DESK });

    world.permissions.request.mockResolvedValueOnce(false);
    press("Save to other.example from now on");
    await vi.waitFor(() => expect(says()).toMatch(/^This is another Paperdesk .*Without that permission/));
    press("Save to other.example from now on");
    expect(await shows("outcome")).toMatch(/^Connected/);
    expect(world.storage.local.values).toEqual({ origin: "https://other.example" });
  });

  it("goes back to the typed address when that one failed, also in front of a Paperdesk", async () => {
    await open({ origin: "", seen: { ...SEEN, address: `${DESK}/#/`, paperdesk: true }, address: `${DESK}/#/` });
    press("Type another address");
    expect(says()).toMatch(/^Where is your Paperdesk\?/);
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    type("wrong.example");
    await vi.waitFor(() => expect(says()).toMatch(/^Where is your Paperdesk\? .*Nothing answered at that address\./));
    expect(document.querySelector<HTMLInputElement>("#address")!.value).toBe("https://wrong.example");
  });

  it("explains itself after a no, and keeps what was typed", async () => {
    await open({ origin: "" });
    world.permissions.request.mockResolvedValueOnce(false);
    type("desk.example");
    await openAgain(); // the browser's question closed it
    expect(says()).toMatch(/Without that permission/);
    expect(document.querySelector<HTMLInputElement>("#address")!.value).toBe(DESK);
    await openAgain();
    expect(says()).not.toMatch(/Without that permission/);
  });

  it("says how connecting went when it was opened again for that", async () => {
    await open({ origin: "", before: { went: { origin: "https://wrong.example", problem: "What answers at that address isn’t Paperdesk." } } });
    expect(says()).toMatch(/isn’t Paperdesk/);
    expect(world.storage.session.values).toEqual({});
  });
});

describe("saving what is in front", () => {
  it("shows the page and the ways to save it, with the keyboard on the main one", async () => {
    await open();
    expect(says()).toMatch(/^The last boats news\.example Save to Paperdesk/);
    for (const way of ["Read now", "Listen", "One sentence at a time", "Look at it first"]) expect(says()).toContain(way);
    expect(says()).not.toContain("Save only the selection");
    expect(document.activeElement!.textContent).toBe("Save to Paperdesk");
  });

  it("keeps it for later behind the page, then says “Saved” and opens it if wanted", async () => {
    await open();
    press("Save to Paperdesk");
    expect(await shows("busy")).toMatch(/^Saving… The last boats/);
    await vi.waitFor(() => expect(world.list.at(-1)).toMatchObject({ active: false, url: expect.stringContaining("&then=later") }));
    await vi.waitFor(async () => { await result({ state: "saved", id: "d1", title: "The last boats", note: "Only a preview was visible." }); expect(view()!.id).toBe("outcome"); });
    expect(says()).toBe("Saved “The last boats” Only a preview was visible. Open");
    press("Open");
    await vi.waitFor(() => expect(world.list.at(-1)!.url).toBe(`${DESK}/#/read/d1`));
  });

  it("goes on in Paperdesk for the other ways", async () => {
    for (const [label, then] of [["Read now", "&then=read"], ["Listen", "&then=listen"], ["One sentence at a time", "&then=sentence"], ["Look at it first", ""]]) {
      await open();
      press(label);
      await vi.waitFor(() => expect(window.close).toHaveBeenCalled());
      expect(world.list.at(-1)).toMatchObject({ active: true, url: expect.stringMatching(new RegExp(`key=[\\w-]{32}${then}$`)) });
      vi.mocked(window.close).mockClear();
    }
  });

  it("offers the selection when there is one", async () => {
    await open({ seen: { ...SEEN, selection: "Nobody looked up" } });
    expect(says()).toContain("Save only the selection “Nobody looked up”");
  });

  it("says what went wrong and tries again", async () => {
    await open();
    press("Save to Paperdesk");
    await vi.waitFor(async () => { await result({ state: "failed", note: "No article here." }); expect(view()!.id).toBe("outcome"); });
    expect(says()).toBe("That didn’t work No article here. Try again");
    press("Try again");
    expect(await shows("ready")).toContain("Save to Paperdesk");
  });

  it("asks for the person when Paperdesk needs them", async () => {
    await open();
    press("Save to Paperdesk");
    await vi.waitFor(() => expect(world.list).toHaveLength(2));
    const key = new URLSearchParams(world.list[1].url.split("?")[1]).get("key");
    await vi.waitFor(async () => { await world.send("background", { to: "popup", key, state: "waiting" }, { id: ID, url: "" }); expect(view()!.id).toBe("outcome"); });
    expect(says()).toMatch(/^Paperdesk needs you It may want you to sign in/);
    press("Go to Paperdesk");
    await vi.waitFor(() => expect(world.list[1].active).toBe(true));
  });
});

describe("a link from the browser’s menu", () => {
  it("is saved as soon as the window opens, whatever page is in front", async () => {
    await open({ seen: null, address: "about:blank", before: { link: { url: "https://news.example/other", title: "The other story" } } });
    expect(await shows("busy")).toMatch(/^Saving… The other story/);
    await vi.waitFor(async () => { await result({ state: "failed", note: "Not allowed." }); expect(view()!.id).toBe("outcome"); });
    press("Open the page");
    await vi.waitFor(() => expect(world.list.at(-1)!.url).toBe("https://news.example/other"));
  });
});

describe("what can’t be saved", () => {
  const cases: [string, object | null, RegExp][] = [
    ["https://news.example/paper.pdf", null, /^This is a PDF Download it first.*Upload in Paperdesk$/],
    ["https://news.example/paper", null, /^This page can’t be saved .*If it is a PDF.*Upload in Paperdesk$/],
    ["chrome://settings", null, /^This page can’t be saved Browsers keep their own pages closed/],
    ["about:reader?url=https%3A%2F%2Fnews.example", null, /^This is your browser’s reader view/],
    ["file:///home/me/story.html", null, /^This is a file on your computer/],
    [`${DESK}/#/library`, { ...SEEN, address: `${DESK}/#/library`, paperdesk: true }, /^This is your Paperdesk/],
  ];
  it.each(cases)("%s", async (address, seen, words) => {
    await open({ address, seen });
    expect(await shows("outcome")).toMatch(words);
  });

  it("leads to the place where a PDF can be added", async () => {
    await open({ address: "https://news.example/paper.pdf", seen: null });
    press("Upload in Paperdesk");
    await vi.waitFor(() => expect(world.list.at(-1)!.url).toBe(`${DESK}/#/add?tab=pdf`));
  });
});
