// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { markdownHtml } from "./import/markdown";
import { mdQuote, mdRemark } from "./mdLines";

describe("lines in Markdown", () => {
  it("stay lines when the file is opened again", async () => {
    const html = await markdownHtml(`${mdQuote("Tea,\nslowly,\nby the window")}\n\n${mdRemark("first line\nsecond line")}`);
    expect(html.match(/<br>/g)).toHaveLength(3);
    expect(html).not.toContain("\\");
  });

  it("keep the paragraphs of a passage apart", () => {
    expect(mdQuote("One\ntwo\n\nThree")).toBe("> One\\\n> two\n>\n> Three");
  });

  it("never turn a marked line into a heading or a list", async () => {
    const html = await markdownHtml(mdQuote("# not a heading\n- not a list\n1984. A year\nends with \\\nlast"));
    expect(html).not.toMatch(/<h\d|<ul|<ol|<li/);
    for (const words of ["# not a heading", "- not a list", "1984. A year", "ends with \\"]) expect(html).toContain(words);
  });

  it("leave a list, a heading and code in a remark as they were written", () => {
    const remark = "# Mine\n- one\n- two\n\n```\na\nb\n```";
    expect(mdRemark(remark)).toBe(remark);
    expect(mdRemark("see:\n- one")).toBe("see:\n- one");
  });
});
