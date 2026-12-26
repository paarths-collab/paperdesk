// A letter (.eml: from a file, or from the address Paperdesk gave out) turned into something to read. Everything is
// done on this device. What a letter says about itself (where to unsubscribe, its page on the web) is read from the
// HTML as it came, before cleaning takes it away. Pictures at the sender's site are not asked for: their place is kept
// and reader/letter shows them once the person says so.
import PostalMime, { decodeWords, type Email } from "postal-mime";
import { sanitizeArticle } from "../extract/sanitize";
import { isTrackingPixel } from "../extract/images";
import { countWords, textOfHtml } from "../extract/text";
import { escAttr } from "../import/blocks";
import { languageOf } from "../import/language";
import { sizeOf } from "../import/pictures";
import { ReaderError, type ExtractResult } from "../types";
import { cleanLink } from "./links";

export interface Unsubscribe { url: string; mail: string; oneClick: boolean }
export interface Letter {
  result: ExtractResult;
  /** Who it is from, for letting in and blocking: the list, or the address. Never the shown name. */
  sender: string;
  /** The newsletter's name, as shown. */
  name: string;
  address: string;
  unsubscribe: Unsubscribe | null;
  /** How many pictures are at the sender's site. Their addresses are kept in data-asset="letter:…". */
  pictures: number;
  /** The number Gmail asks for before it forwards, and the link it offers. */
  gmail: { code: string; link: string } | null;
  /** The same letter again has the same key. */
  key: string;
}

const PIXEL = [/\/wf\/open\?/i, /\/ss\/o\/.+\/ho\.gif/i, /open\.convertkit-mail\d*\.com\//i, /convertkit-mail\d*\.com\/o\//i, /substack\.com\/api\/v1\/email\/open/i, /substack\.com\/o\//i, /\/o\/eJ/i, /list-manage\.com\/track\/open/i, /\/open\/\d+\//i, /\/track(ing)?\/open/i];
// Never by a tiny font size alone: some letters wrap everything in one.
const HIDDEN = /(^|;)\s*(display\s*:\s*none|visibility\s*:\s*hidden|max-height\s*:\s*0(px)?\s*(!|;|$)|mso-hide\s*:\s*all[^;]*;\s*display\s*:\s*none)/i;
const VIEW = /view\s*(this\s*)?(e-?mail|letter|post|newsletter)?\s*(online|in\s*(your\s*|the\s*)?browser|on\s*(the\s*)?web)|read\s*(it\s*)?(online|in\s*browser|on\s*(the\s*)?web)|web\s*version|ब्राउज़र में देखें/i;
/** Characters of the letter's own pictures kept inside it, at most. */
const ROOM = 2_000_000;
const DEEP = 200;

const clean = (s: string | undefined) => (s ?? "").replace(/\0/g, "").trim();
const header = (mail: Email, key: string): string => {
  const found = mail.headers.find((h) => h.key === key)?.value;
  try { return found ? clean(decodeWords(found)) : ""; } catch { return clean(found); }
};
const addresses = (value: string): string[] => [...value.matchAll(/<\s*([^<>]+?)\s*>/g)].map((m) => m[1].replace(/\s+/g, ""));
const isWeb = (s: string) => /^https?:\/\//i.test(s);

/** A letter declared as UTF-8 that holds Windows-1252 bytes shows "�": read again the old way. */
async function parse(bytes: Uint8Array): Promise<Email> {
  const mail = await PostalMime.parse(bytes);
  if (!`${mail.subject}${mail.text}${mail.html}`.includes("\ufffd")) return mail;
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 200_000));
  if (!/charset="?utf-8/i.test(head)) return mail;
  const again = await PostalMime.parse(Uint8Array.from(new TextDecoder("latin1").decode(bytes).replace(/charset="?utf-8"?/gi, "charset=windows-1252"), (c) => c.charCodeAt(0)));
  return again;
}

/** "Fwd: Fw: Title" is the title; who it first came from stands in the block Gmail and others write above it. */
function forwarded(mail: Email, text: string): { subject: string; name: string; address: string } {
  const subject = clean(mail.subject).replace(/^((fwd?|wg|tr)\s*:\s*)+/i, "");
  if (subject === clean(mail.subject)) return { subject, name: "", address: "" };
  const m = /(?:Forwarded message|Original Message|Begin forwarded message)[\s\S]{0,300}?\bFrom:\s*\*?([^\n<]*?)\*?\s*<\s*(?:mailto:)?([^\s>]+@[^\s>]+?)\s*>/i.exec(text);
  return { subject, name: clean(m?.[1]).replace(/^"|"$/g, ""), address: clean(m?.[2]) };
}

/** Nothing nested thousands deep: it would use up the stack further on. */
function flatten(root: Element) {
  const walk: [Element, number][] = [[root, 0]];
  while (walk.length) {
    const [el, depth] = walk.pop()!;
    if (depth >= DEEP) { el.textContent = el.textContent; continue; }
    for (const child of el.children) walk.push([child, depth + 1]);
  }
}

/** Layout tables become blocks; a table with headings, or one that looks like figures, stays a table. */
function flattenTables(body: Element) {
  const tables = [...body.querySelectorAll("table")].reverse();
  for (const table of tables) {
    const rows = [...table.querySelectorAll("tr")].filter((r) => r.closest("table") === table);
    const cells = rows.map((r) => [...r.children].filter((c) => /^T[DH]$/.test(c.tagName)));
    const headed = cells.some((r) => r.some((c) => c.tagName === "TH"));
    const data = table.getAttribute("role") !== "presentation" && !table.querySelector("table, p, h1, h2, h3, div, img, ul, ol")
      && cells.length >= 2 && cells[0].length >= 2 && cells.every((r) => r.length === cells[0].length && r.every((c) => (c.textContent || "").trim().length <= 80));
    if (headed || data) continue;
    const out: Node[] = [];
    for (const cell of cells.flat()) {
      if (!(cell.textContent || "").trim() && !cell.querySelector("img")) continue;
      const div = table.ownerDocument.createElement("div");
      div.append(...cell.childNodes);
      out.push(div);
    }
    table.replaceWith(...out);
  }
}

interface Page { html: string; view: string; unsubscribe: string; gmailLink: string; pictures: number }

function page(mail: Email, listed: string[]): Page {
  const out: Page = { html: "", view: "", unsubscribe: "", gmailLink: "", pictures: 0 };
  if (!mail.html) return out;
  const doc = new DOMParser().parseFromString(mail.html.replace(/\0/g, ""), "text/html"), body = doc.body;
  flatten(body);
  for (const a of body.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href")!.trim(), words = (a.textContent || "").replace(/\s+/g, " ").trim();
    if (!out.view && isWeb(href) && VIEW.test(words)) out.view = cleanLink(href);
    if (!out.unsubscribe && isWeb(href) && /unsubscribe|opt[- ]?out|सदस्यता रद्द/i.test(words + " " + href)) out.unsubscribe = href;
    if (!out.gmailLink && /^https:\/\/mail(-settings)?\.google\.com\/mail\/vf-/i.test(href)) out.gmailLink = href;
    const kept = cleanLink(href, words, listed);
    if (kept) a.setAttribute("href", kept);
    else if (!href.startsWith("#")) a.removeAttribute("href");
  }
  body.querySelectorAll("[style]").forEach((el) => { if (HIDDEN.test(el.getAttribute("style")!)) el.remove(); });
  body.querySelectorAll("[hidden]").forEach((el) => el.remove());

  const own = new Map(mail.attachments.filter((a) => a.contentId).map((a) => [a.contentId!.replace(/^<|>$/g, ""), a]));
  let room = ROOM;
  for (const img of body.querySelectorAll("img")) {
    const src = (img.getAttribute("src") || "").trim();
    img.removeAttribute("data-asset");
    for (const side of ["width", "height"]) {
      const n = /^\s*(\d{1,4})(px)?\s*$/.exec(img.getAttribute(side) || "")?.[1];
      if (n) img.setAttribute(side, n); else img.removeAttribute(side);
    }
    if (/^cid:/i.test(src)) {
      const part = own.get(decodeURIComponent(src.slice(4)));
      const bytes = part ? new Uint8Array(typeof part.content === "string" ? new TextEncoder().encode(part.content) : part.content) : null;
      const at = bytes && sizeOf(bytes);
      if (!bytes || !at || at.type === "image/svg+xml" || bytes.length * 1.34 > room || (at.width <= 3 && at.height <= 3)) { img.remove(); continue; }
      let binary = "";
      for (let i = 0; i < bytes.length; i += 32_768) binary += String.fromCharCode(...bytes.subarray(i, i + 32_768));
      const data = `data:${at.type};base64,${btoa(binary)}`;
      room -= data.length;
      img.setAttribute("src", data);
    } else if (isWeb(src)) {
      const w = Number(img.getAttribute("width")), h = Number(img.getAttribute("height"));
      if (PIXEL.some((p) => p.test(src)) || isTrackingPixel(img) || (w && h && w <= 3 && h <= 3)) { img.remove(); continue; }
      img.removeAttribute("src");
      out.pictures++;
      img.setAttribute("data-asset", `letter:${encodeURIComponent(src)}`);
    } else if (!/^data:image\/(png|jpe?g|gif|webp);/i.test(src)) img.remove();
  }
  flattenTables(body);
  out.html = body.innerHTML;
  return out;
}

/** A letter with no HTML: its paragraphs, with the addresses in them as links. */
function fromText(text: string, listed: string[]): string {
  return text.replace(/\r\n?/g, "\n").split(/\n[ \t]*\n+/).map((p) => p.trim()).filter(Boolean).map((p) => {
    const lines = p.split("\n"), short = lines.every((l) => l.length < 60);
    const body = lines.map((line) => line.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:)\]])/g).map((bit, i) => (i % 2 ? `<a href="${escAttr(cleanLink(bit, "", listed) || bit)}">${escAttr(bit.length > 60 ? new URL(bit).hostname + "/…" : bit)}</a>` : escAttr(bit))).join(""));
    return `<p>${body.join(short ? "<br>" : " ")}</p>`;
  }).join("");
}

async function hex(text: string): Promise<string> {
  const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...sum].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function readLetter(bytes: Uint8Array): Promise<Letter> {
  let mail: Email;
  try { mail = await parse(bytes); } catch { throw new ReaderError("no-article", "This letter can’t be read."); }
  if (!mail.headers.some((h) => h.key === "from" || h.key === "subject")) throw new ReaderError("no-article", "This file doesn’t hold a letter.");
  const text = clean(mail.text), inner = forwarded(mail, text || textOfHtml(mail.html ?? ""));
  const from = { name: clean(mail.from?.name), address: clean(mail.from?.address).toLowerCase() };
  const list = header(mail, "list-id"), listId = (addresses(list)[0] ?? list).toLowerCase().replace(/\s+/g, "").slice(0, 300);
  const listed = addresses(header(mail, "list-unsubscribe"));
  const found = page(mail, listed);
  const html = sanitizeArticle(found.html || fromText(text, listed));
  const words = textOfHtml(html);
  if (!words.trim() && !found.pictures) throw new ReaderError("no-article", "There are no words in this letter.");

  const url = [addresses(header(mail, "list-post"))[0], addresses(header(mail, "x-newsletter"))[0] ?? header(mail, "x-newsletter"), found.view].find((u) => u && isWeb(u)) ?? "";
  const web = listed.find(isWeb) ?? "", post = listed.find((u) => /^mailto:/i.test(u)) ?? "";
  const link = web || found.unsubscribe;
  const unsubscribe = link || post ? { url: link, mail: post, oneClick: /^https:/i.test(web) && /one-click/i.test(header(mail, "list-unsubscribe-post")) } : null;
  const address = inner.address.toLowerCase() || from.address;
  const name = list.replace(/<[^>]*>/, "").replace(/^"|"$/g, "").trim() || inner.name || from.name || address || "Unknown sender";
  const gmail = address === "forwarding-noreply@google.com" || /^forwarding-noreply@google\.com$/.test(from.address)
    ? { code: /(?<!\d)\d{6,10}(?!\d)/.exec(`${mail.subject}\n${text}`)?.[0] ?? "", link: found.gmailLink || (/https:\/\/mail(-settings)?\.google\.com\/mail\/vf-\S+/i.exec(text)?.[0] ?? "") } : null;
  const date = mail.date && !Number.isNaN(Date.parse(mail.date)) ? new Date(mail.date).toISOString() : "";
  const title = inner.subject || words.split("\n")[0].slice(0, 120) || "A letter without a subject";
  return {
    result: {
      title, author: inner.name || from.name, siteName: name, url, html, text: words, words: countWords(words), leadImage: "",
      published: date, previewOnly: false, extractor: "mail", lang: languageOf("", words) || undefined, notes: [],
    } as ExtractResult,
    sender: listId ? `list:${listId}` : `from:${address}`,
    name, address, unsubscribe, pictures: found.pictures, gmail,
    key: "mail:" + (await hex([mail.messageId ?? "", from.address, mail.subject ?? "", mail.messageId ? "" : `${mail.date}\n${words}`].join("\n"))),
  };
}