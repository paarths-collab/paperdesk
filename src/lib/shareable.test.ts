// @vitest-environment jsdom
// A letter passed on to someone else says nothing about who it was sent to.
import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { setCurrentUser } from "./db";
import { epubOf } from "./export/epub";
import { exportNotesMarkdown } from "./exporter";
import { gather, KINDS } from "./export/base";
import { openZip } from "./import/zip";
import { DEFAULT_MEANINGS } from "./meanings";
import { putHighlight, saveDoc } from "./repo";

it("leaves a letter's own address and its unsubscribe link out of what is exported", async () => {
  setCurrentUser("shareable");
  const html = `<p>Some words. <a href="https://x.example/unsubscribe?token=MYTOKEN">Unsubscribe</a> <a href="https://x.example/c?u=MYID">More</a> <a href="https://x.example/story">A story</a></p>`;
  const d = await saveDoc({ kind: "article", title: "News", author: "", siteName: "", url: "https://x.example/view?e=MYID", sourceKey: "mail:1", html, text: "Some words.", words: 2, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "mail" });
  await putHighlight({ id: "h", docId: d.id, color: "yellow", note: "", start: 0, end: 4, text: "Some", prefix: "", suffix: "", created: 1, updatedAt: 1, deleted: false });
  const zip = await openZip(new File([await (await epubOf(d)).arrayBuffer()], "x.epub"));
  let all = "";
  for (const name of zip.names) all += new TextDecoder().decode(await zip.bytes(name));
  all += JSON.stringify(await gather({}, KINDS, DEFAULT_MEANINGS));
  all += await (await exportNotesMarkdown()).text();
  expect(all).not.toMatch(/MYTOKEN|MYID/);
  expect(all).toContain("https://x.example/story");
});
