// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { create, type KitApi } from "./kit";
import { lookingAt, readSoFar } from "./passage";
import type { Reader } from "./reader";
import { installDomStubs } from "./test-env";

/** A page of which only this stretch of the window (from, to) holds text: line 0 at its top, a line every 20 px, ten letters to a line. */
const page = (from: number, to: number, progress: number) => ({
  api: {
    progress, root: { getBoundingClientRect: () => ({ top: from, bottom: to, height: to - from, left: 0, width: 300 }) }, text: () => "x".repeat(((to - from) / 20) * 10),
    textAt: (_x: number, y: number) => (y >= from && y < to ? Math.floor((y - from) / 20) * 10 : -1), position: () => ({ offset: Math.max(0, Math.floor((90 - from) / 20) * 10) }), openedAt: () => null,
  } as unknown as KitApi,
  attention: null,
});

describe("what someone is looking at", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is about a third down the window, and lower towards the end", () => {
    vi.stubGlobal("innerHeight", 1000);
    expect(lookingAt(page(-2000, 5000, 0.2))).toBe(1190); // 380 px down
    expect(lookingAt(page(-9000, 1000, 1))).toBe(4850); // 700 px down
  });
  it("is the end of a text that ends high up in the window", () => {
    vi.stubGlobal("innerHeight", 1000);
    const p = page(-4000, 240, 1);
    expect(lookingAt(p)).toBe(p.api.text().length - 1);
  });
});

describe("how far reading got, at a table or a piece of code", () => {
  let api: KitApi;
  afterEach(() => { api.destroy(); document.body.innerHTML = ""; });
  /** What counts as read with the eyes on these words. */
  const read = (html: string, at: string) => {
    installDomStubs();
    document.body.innerHTML = `<article>${html}</article>`;
    api = create({ root: document.querySelector("article")!, docId: "d" });
    const place = api.text().indexOf(at);
    return api.text().slice(0, readSoFar({ api, attention: { exact: () => place, steady: () => null } as Reader["attention"] }));
  };
  const table = `<table><tbody>${[1, 2, 3, 4, 5].map((i) => `<tr><td>Year ${i}</td><td>Height ${i}</td></tr>`).join("")}</tbody></table>`;
  const code = `<pre>${[1, 2, 3, 4, 5].map((i) => `line${i} = measure()`).join("\n")}</pre>`;

  it("is the end of the one being looked at, not of the paragraph after it", () => {
    for (const [html, at, last] of [[table, "Height 3", "Height 5"], [code, "line3", "line5 = measure()"]]) {
      for (const after of ["<p>Still to come.</p>", ""]) {
        expect(read(`<p>Before.</p>${html}${after}`, at).endsWith(last)).toBe(true);
        api.destroy();
      }
    }
  });
  it("is the end of the paragraph being read in a cell too big for one passage", () => {
    const cell = [1, 2, 3].map((i) => `<p>Part ${i}. ${"It goes on. ".repeat(500)}End ${i}.</p>`).join("");
    expect(read(`<table><tbody><tr><td>${cell}</td></tr></tbody></table><p>Still to come.</p>`, "Part 2").endsWith("End 2.")).toBe(true);
  });
});

describe("where a page was opened at", () => {
  it("is what someone is looking at until they scroll", () => {
    const p = page(-2000, 5000, 0.2);
    (p.api as { openedAt: () => number }).openedAt = () => 4321;
    expect(lookingAt(p)).toBe(4321);
  });
});
