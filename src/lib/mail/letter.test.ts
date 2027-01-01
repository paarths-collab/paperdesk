// @vitest-environment jsdom
import { expect, it } from "vitest";
import { sanitizeArticle } from "../extract/sanitize";
import { readLetter } from "./letter";
import { cleanLink } from "./links";

const bytes = (s: string) => new TextEncoder().encode(s);
const eml = (head: string, body: string, type = "text/html; charset=utf-8") => bytes(`${head}\r\nContent-Type: ${type}\r\n\r\n${body}`);
const HEAD = 'From: "Jo" <jo@news.example>\r\nSubject: The week\r\nDate: Fri, 25 Dec 2026 10:00:00 +0000\r\nMessage-ID: <w1@news.example>';

it("reads a list's letter: unsubscribe and web page before cleaning, hidden parts and pixels gone, pictures held back", async () => {
  const l = await readLetter(eml(`${HEAD}\r\nList-Id: The Weekly <weekly.news.example>\r\nList-Unsubscribe: <mailto:off@news.example>, <https://news.example/u?token=abc>\r\nList-Unsubscribe-Post: List-Unsubscribe=One-Click`,
    `<div style="display:none;font-size:1px;max-height:0">PREVIEW</div>
     <table role="presentation" style="font-size:0"><tr><td><h1>Big news</h1><p>A long story about the sea. <a href="https://news.example/story?utm_source=mail&id=3">Read on</a></p>
       <img src="https://cdn.news.example/a.png" width="600" height="300" alt="The sea"><img src="https://news.example/o/eJabc" alt=""><img src="https://x.example/p.gif" width="1" height="1">
       <table><tr><th>Day</th><th>Tide</th></tr><tr><td>Mon</td><td>3 m</td></tr></table>
       <p><a href="https://news.example/w/1">View in browser</a></p><p><a href="https://news.example/u?token=abc">Unsubscribe</a></p></td></tr></table>\0`));
  const { result: r } = l;
  expect([r.title, r.siteName, r.author, r.url, r.published.slice(0, 10), r.extractor]).toEqual(["The week", "The Weekly", "Jo", "https://news.example/w/1", "2026-12-25", "mail"]);
  expect(r.text).toContain("A long story about the sea.");
  expect(r.text).not.toContain("PREVIEW");
  expect(r.html).toContain("<table>");
  expect(r.html.match(/<table/g)).toHaveLength(1);
  expect(r.html).toContain('href="https://news.example/story?id=3"');
  expect(r.html).toContain('data-asset="letter:https%3A%2F%2Fcdn.news.example%2Fa.png"');
  expect(r.html).not.toMatch(/src="https|o\/eJ|p\.gif/);
  expect(l.pictures).toBe(1);
  expect(l.sender).toBe("list:weekly.news.example@news.example");
  expect(l.unsubscribe).toEqual({ url: "https://news.example/u?token=abc", mail: "mailto:off@news.example", oneClick: true });
  // Cleaning again, as the reader does, keeps the pictures' places.
  expect(sanitizeArticle(r.html)).toContain("data-asset");
});

it("keeps a letter's own pictures inside it", async () => {
  const png = btoa(String.fromCharCode(137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 40, 0, 0, 0, 30, 8, 2, 0, 0, 0));
  const l = await readLetter(bytes(`${HEAD}\r\nMIME-Version: 1.0\r\nContent-Type: multipart/related; boundary=b\r\n\r\n--b\r\nContent-Type: text/html\r\n\r\n<p>See <img src="cid:one@x" alt="chart"></p>\r\n--b\r\nContent-Type: image/png\r\nContent-ID: <one@x>\r\nContent-Transfer-Encoding: base64\r\n\r\n${png}\r\n--b--\r\n`));
  expect(l.result.html).toContain('src="data:image/png;base64,');
  expect(l.pictures).toBe(0);
});

it("reads plain text, forwarded letters, the wrong charset and Hindi", async () => {
  const plain = await readLetter(eml(HEAD, "First part\nof it.\n\nSee https://a.example/x?utm_medium=mail now.", "text/plain; charset=utf-8"));
  expect(plain.result.html).toContain("<p>First part<br>of it.</p>");
  expect(plain.result.html).toContain('href="https://a.example/x"');
  const fwd = await readLetter(eml('From: Me <me@home.example>\r\nSubject: Fwd: Tides', "---------- Forwarded message ---------\nFrom: Sea Weekly <sea@tides.example>\nDate: today\n\nThe tide is high.", "text/plain"));
  // The block in the letter says who to show, never who sent it.
  expect([fwd.result.title, fwd.result.siteName, fwd.sender, fwd.address]).toEqual(["Tides", "Sea Weekly", "from:me@home.example", "me@home.example"]);
  const latin = new Uint8Array([...bytes(`${HEAD}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\ncaf`), 0xe9]);
  expect((await readLetter(latin)).result.text).toContain("café");
  const hindi = await readLetter(eml("From: a@b.example\r\nSubject: =?utf-8?B?4KSo4KSu4KS44KWN4KSk4KWH?=", "<p dir='auto'>आज की खबर बहुत अच्छी है और लंबी भी है।</p>"));
  expect([hindi.result.title, hindi.result.lang?.slice(0, 2)]).toEqual(["नमस्ते", "hi"]);
});

it("shows Gmail's forwarding number, and refuses what is no letter", async () => {
  const l = await readLetter(eml("From: forwarding-noreply@google.com\r\nSubject: (#123456789) Gmail Forwarding Confirmation", "Confirm: https://mail.google.com/mail/vf-abc", "text/plain"));
  expect(l.gmail).toEqual({ code: "123456789", link: "https://mail.google.com/mail/vf-abc" });
  await expect(readLetter(bytes("just some words"))).rejects.toThrow();
});

it("leaves links that do something exactly as they are", () => {
  for (const u of ["https://x.substack.com/action/disable_email?token=1", "https://a.example/confirm?utm_source=a"]) expect(cleanLink(u)).toBe(u);
  expect(cleanLink("https://x.substack.com/p/story?r=abc&token=1&utm_source=x")).toBe("https://x.substack.com/p/story");
  const wrapped = "https://substack.com/redirect/2/" + btoa(JSON.stringify({ e: "https://b.example/p?token=9&id=1" }));
  expect(cleanLink(wrapped)).toBe("https://b.example/p?id=1");
  expect(cleanLink("javascript:alert(1)")).toBe("");
});

it("reads a crafted letter as quickly as any other", async () => {
  const slow = [
    eml("From: a@b.example\r\nSubject: Fwd: x", `Forwarded message From:${" ".repeat(20_000)}x`, "text/plain"),
    eml(HEAD, `<p>Words</p><img src="https://a.example${"/ss/o/x".repeat(80_000)}">`),
    eml(`${HEAD}\r\nList-Unsubscribe: <${" ".repeat(20_000)}x`, "Words", "text/plain"),
    eml(`${HEAD}\r\nList-Id: ${"<".repeat(200_000)}`, "Words", "text/plain"),
  ];
  const start = performance.now();
  for (const letter of slow) await readLetter(letter);
  expect(performance.now() - start).toBeLessThan(5000);
}, 60_000);

it("drops a picture whose name can’t be read, not the letter", async () => {
  const l = await readLetter(eml(HEAD, '<p>Words</p><img src="cid:%">'));
  expect([l.result.text.trim(), l.result.html.includes("<img")]).toEqual(["Words", false]);
});
