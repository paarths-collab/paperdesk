// @vitest-environment jsdom
// The rules of the browser extension (extension/shared.js) and the two functions that read a page (read-page.js).
import { afterEach, describe, expect, it } from "vitest";
import { captureAddress, checkAddress, isKey, itemAddress, KEEP_FOR, kindOf, mayHave, newKey, sitePattern, WAYS } from "../../extension/shared.js";
import { lookAtPage, readPage } from "../../extension/read-page.js";
import { isHandOverKey } from "./capture-logic";
import { WAYS as APP_WAYS, wayOf } from "./capture/ways";
import { parseHash } from "./router";

describe("the address of a Paperdesk", () => {
  it("is taken as somebody types it, and kept as an origin", () => {
    const takes: [string, string][] = [
      ["paperdesk.example", "https://paperdesk.example"],
      ["  https://paperdesk.example/#/library?sort=new ", "https://paperdesk.example"],
      ["HTTPS://Paperdesk.Example:8443/x", "https://paperdesk.example:8443"],
      ["localhost:5173", "http://localhost:5173"],
      ["127.0.0.1:5173/", "http://127.0.0.1:5173"],
      ["http://localhost", "http://localhost"],
      ["localhost.example", "https://localhost.example"],
    ];
    for (const [typed, origin] of takes) expect(checkAddress(typed), typed).toEqual({ origin });
  });

  it("must be safe: https, or this computer", () => {
    expect(checkAddress("http://paperdesk.example").problem).toMatch(/starts with https:\/\//);
    expect(checkAddress("http://localhost.evil.example").problem).toMatch(/starts with https:\/\//);
    expect(checkAddress("https://me:secret@paperdesk.example").problem).toMatch(/name and password/);
    expect(checkAddress("").problem).toMatch(/Type the address/);
    for (const typed of ["javascript:alert(1)", "file:///etc/passwd", "ftp://paperdesk.example", "chrome://settings", "https://", "two words", "https://[::1]:3000"]) {
      expect(checkAddress(typed), typed).toEqual({ problem: "That doesn’t look like a web address." });
    }
  });

  it("asks the browser for that one site only", () => {
    expect(sitePattern("https://paperdesk.example")).toBe("https://paperdesk.example/*");
    expect(sitePattern("http://localhost:5173")).toBe("http://localhost/*");
  });
});

describe("the one-time key", () => {
  it("is long, different every time, and one both sides recognise", () => {
    const keys = Array.from({ length: 200 }, newKey);
    expect(new Set(keys).size).toBe(200);
    for (const key of keys) expect([key.length, isKey(key), isHandOverKey(key)]).toEqual([32, true, true]);
    for (const not of ["", "short", "x".repeat(31), "x".repeat(33), "x".repeat(31) + "/", undefined, 5, ["x".repeat(32)]]) expect(isKey(not)).toBe(false);
  });

  it("travels in an address the app understands, with the way to go on", () => {
    const key = newKey(), O = "https://paperdesk.example";
    const at = (then?: string) => parseHash(captureAddress(O, key, then).slice(O.length + 1));
    expect([...WAYS].sort()).toEqual([...APP_WAYS].sort());
    for (const way of WAYS) {
      expect(at(way).name).toBe("capture");
      expect(Object.fromEntries(at(way).params)).toEqual({ from: "extension", key, then: way });
      expect(wayOf(at(way).params.get("then"))).toBe(way);
    }
    expect(at("").params.has("then")).toBe(false);
    expect(at("anything&from=x").params.has("then")).toBe(false);
    expect(parseHash(itemAddress(O, "a/b").slice(O.length + 1))).toMatchObject({ name: "read", id: "a/b" });
  });
});

describe("who may have a page", () => {
  const now = 1_000_000, origin = "http://localhost:5173";
  const order = { key: "k", then: "later", tab: 5, until: now + KEEP_FOR };
  const sender = { id: "me", url: `${origin}/#/capture?from=extension`, frameId: 0, tab: { id: 5 } };
  const may = (o: object | undefined, s: object, here: object = {}) => mayHave(o, s, { id: "me", origin, now, ...here });

  it("is only the tab that was opened for it, on exactly the connected Paperdesk, in time", () => {
    expect(may(order, sender)).toBe(true);
    const refused: [string, object | undefined, object, object?][] = [
      ["an unknown key", undefined, sender],
      ["another extension", order, { ...sender, id: "other" }],
      ["another tab", order, { ...sender, tab: { id: 6 } }],
      ["no tab", order, { ...sender, tab: undefined }],
      ["a frame inside the page", order, { ...sender, frameId: 3 }],
      ["another site", order, { ...sender, url: "https://evil.example/#/capture" }],
      ["the same host on another port", order, { ...sender, url: "http://localhost:8080/" }],
      ["the same host without https", order, { ...sender, url: "https://localhost:5173/" }],
      ["no address", order, { ...sender, url: undefined }],
      ["too late", { ...order, until: now }, sender],
      ["nothing connected", order, { ...sender, url: "" }, { origin: "" }],
    ];
    for (const [what, o, s, here] of refused) expect(may(o, s, here), what).toBe(false);
  });
});

describe("what kind of page it is", () => {
  const O = "https://paperdesk.example", html = { type: "text/html" };
  it("knows what can be saved, and why the rest can’t", () => {
    const cases: [string | undefined, object | null, string][] = [
      ["https://news.example/story", html, "page"],
      ["https://news.example/notes.txt", { type: "text/plain" }, "page"],
      ["https://news.example/old", { type: "application/xhtml+xml" }, "page"],
      ["https://news.example/paper.pdf?dl=1", null, "pdf"],
      ["https://news.example/paper", { type: "application/pdf" }, "pdf"],
      ["https://news.example/paper", { type: "text/html", pdf: true }, "pdf"],
      ["https://news.example/what-is-a.pdf-file", html, "page"],
      ["https://news.example/story?from=a.pdf", html, "page"],
      ["file:///home/me/page.html", null, "file"],
      ["about:reader?url=https%3A%2F%2Fnews.example%2Fstory", null, "reader"],
      ["https://news.example/paper", null, "locked"],
      ["chrome://settings", null, "closed"],
      ["https://news.example/photo.png", { type: "image/png" }, "closed"],
      [undefined, null, "closed"],
      [`${O}/#/library`, html, "paperdesk"],
      ["https://other-desk.example/", { type: "text/html", paperdesk: true }, "paperdesk"],
    ];
    for (const [address, seen, kind] of cases) expect(kindOf(address, seen, O), String(address)).toBe(kind);
    expect(kindOf("https://news.example/", html, "")).toBe("page");
  });
});

describe("reading a page", () => {
  afterEach(() => { document.documentElement.innerHTML = "<head></head><body></body>"; delete (document as { contentType?: string }).contentType; });
  const show = (body: string, head = "<title>Story</title>") => { document.head.innerHTML = head; document.body.innerHTML = body; };
  const select = (from: Node, a: number, to: Node, b: number) => { const r = document.createRange(); r.setStart(from, a); r.setEnd(to, b); getSelection()!.removeAllRanges(); getSelection()!.addRange(r); };
  const read = (part = "page", light = 1e6, most = 1e7) => readPage(part, light, most) as { url: string; title: string; html: string; plain: boolean; tooBig?: boolean };

  it("tells what is on it before anything is saved", () => {
    show("<p>One  two\nthree</p>");
    select(document.querySelector("p")!.firstChild!, 0, document.querySelector("p")!.firstChild!, 8);
    expect(lookAtPage()).toMatchObject({ address: location.href, title: "Story", type: "text/html", pdf: false, selection: "One two", paperdesk: false });
    show("", '<link rel="manifest" href="/manifest.webmanifest"><meta name="apple-mobile-web-app-title" content="Paperdesk">');
    expect(lookAtPage().paperdesk).toBe(true);
    show('<embed type="application/pdf">');
    expect(lookAtPage().pdf).toBe(true);
  });

  it("recognises the app’s own page", async () => {
    const index = (await import("../../index.html?raw")).default as string;
    expect(index).toContain('<link rel="manifest" href="/manifest.webmanifest"');
    expect(index).toMatch(/<meta name="apple-mobile-web-app-title" content="Paperdesk"/);
  });

  it("takes the page as it is now, and leaves it as it was", () => {
    show("<article><h1>Story</h1><p>First.</p></article>");
    document.querySelector("article")!.insertAdjacentHTML("beforeend", "<p>Added by a script.</p>");
    const was = document.documentElement.outerHTML, page = read();
    expect(page).toMatchObject({ url: location.href, title: "Story", part: "page", plain: false });
    expect(page.html).toContain("Added by a script.");
    expect(document.documentElement.outerHTML).toBe(was);
  });

  it("includes what web components show, with their slots filled", () => {
    show("<x-story><b>From outside.</b></x-story>");
    document.querySelector("x-story")!.attachShadow({ mode: "open" }).innerHTML = "<article><h1>Inside</h1><slot>nothing</slot></article>";
    expect(read().html).toContain("<article><h1>Inside</h1><b>From outside.</b></article>");
  });

  it("leaves scripts and styles out of a heavy page, and refuses one that is far too big", () => {
    show(`<p>Words</p><script>let x = "${"x".repeat(500)}";</script>`, '<title>Big</title><style>p{color:red}</style><script type="application/ld+json">{"author":"Ida"}</script>');
    expect(read("page", 100_000).html).toContain("color:red");
    const light = read("page", 200).html;
    expect(light).toContain("<p>Words</p>");
    expect(light).toContain('{"author":"Ida"}');
    expect(light).not.toMatch(/color:red|xxxx/);
    expect(document.querySelector("style")).not.toBeNull();
    expect(read("page", 100, 100)).toEqual({ tooBig: true });
  });

  it("keeps what selected words were: a list, a heading, or plain words", () => {
    show("<main><h2>Old boats</h2><ul class='l'><li>1961: forty</li><li>1994: eleven</li><li>Now: four</li></ul><p>She keeps <em>the old ledgers</em> in a cupboard.</p></main>");
    const [a, b] = document.querySelectorAll("li");
    select(a.firstChild!, 0, b.firstChild!, 4);
    expect(read("selection").html).toBe('<div><ul class="l"><li>1961: forty</li><li>1994</li></ul></div>');
    select(a.firstChild!, 6, a.firstChild!, 11);
    expect(read("selection").html).toBe('<div><ul class="l"><li>forty</li></ul></div>');
    select(document.querySelector("h2")!.firstChild!, 0, document.querySelector("h2")!.firstChild!, 3);
    expect(read("selection").html).toBe("<div><h2>Old</h2></div>");
    const p = document.querySelector("main > p")!;
    select(p.firstChild!, 4, p.lastChild!, 3);
    expect(read("selection").html).toBe("<div><p>keeps <em>the old ledgers</em> in</p></div>");
  });

  it("makes a paragraph of words that are in none", () => {
    show("<div>Loose <b>words</b> here</div>");
    const div = document.querySelector("div")!;
    select(div.firstChild!, 0, div.lastChild!, 5);
    expect(read("selection").html).toBe("<p>Loose <b>words</b> here</p>");
  });

  it("hands over a text file as text", () => {
    document.body.innerHTML = "<pre>A walk\n\nIn the rain &lt;3</pre>";
    Object.defineProperty(document, "contentType", { value: "text/plain", configurable: true });
    expect(read()).toMatchObject({ plain: true, html: "A walk\n\nIn the rain <3" });
  });
});
