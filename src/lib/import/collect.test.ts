// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { collector } from "./collect";
import { startWork, wasStopped } from "./steps";

describe("collector", () => {
  it("cleans and counts blocks, and keeps only the ids something links to", async () => {
    const c = collector(startWork());
    await c.add('<h2 id="c1">One</h2>');
    await c.add('<p id="p1">First <a href="#n1">note</a><script>alert(1)</script></p>');
    await c.add('<p><a id="n1"></a>The <a id="p9"></a>note, <a href="#gone">see <b>there</b></a>.</p>');
    const r = await c.finish();
    expect(r.html).toBe('<h2>One</h2>\n<p>First <a href="#rd-n1">note</a></p>\n<p><a id="rd-n1"></a>The note, see <b>there</b>.</p>');
    expect(r.text).toBe("One\n\nFirst note\n\nThe note, see there.");
    expect(r.words).toBe(7);
  });

  it("keeps a pause between two paragraphs, but not at the start, beside a heading or at the end", async () => {
    const c = collector(startWork());
    for (const b of ["<hr>", "<h2>One</h2>", "<hr>", "<p>a</p>", "<hr>", "<hr>", "<p>b</p>", "<hr>", "<h2>Two</h2>", "<p>c</p>", "<hr>"]) await c.add(b);
    expect((await c.finish()).html).toBe("<h2>One</h2>\n<p>a</p>\n<hr>\n<p>b</p>\n<h2>Two</h2>\n<p>c</p>");
  });

  it("gives the same result in stretches, and gives the page a turn in between", async () => {
    let turns = 0;
    const c = collector({ say() {}, async step() { turns++; } });
    for (let i = 0; i < 600; i++) await c.add(`<p>Paragraph ${i} of a long, long book that goes on and on for quite a while, so that it needs several stretches.</p>`);
    const r = await c.finish();
    expect(r.html.split("\n")).toHaveLength(600);
    expect(r.text.split("\n\n")).toHaveLength(600);
    expect(r.words).toBe(600 * 22);
    expect(turns).toBeGreaterThan(3);
  });

  it("stops at the next step once the job was stopped", async () => {
    const stop = new AbortController(), work = startWork(undefined, stop.signal);
    await work.step();
    stop.abort();
    const e = await work.step().catch((x) => x);
    expect(wasStopped(e)).toBe(true);
    expect(wasStopped(new Error("other"))).toBe(false);
  });
});
