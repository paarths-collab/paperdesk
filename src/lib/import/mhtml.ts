// Saved web pages that come as one file: .mht and .mhtml (parts like an e-mail) and Safari's .webarchive (a property
// list). The page and its pictures are put back together, then read like any saved page.
import type { Converted } from "./collect";
import { htmlToResult } from "./html";
import { plist } from "./plist";
import { tooLong } from "./made";
import type { Work } from "./steps";
import { damaged, type Bytes } from "./zip";

const FILE_MAX = 60 * 1024 * 1024, PARTS = 2000, DEPTH = 4;

interface Part { type: string; charset: string; location: string; id: string; bytes: Bytes }

const latin = (s: string): Bytes => Uint8Array.from(s, (c) => c.charCodeAt(0));
/** The bytes as one letter each, so that they survive being cut up as text. */
function binary(b: Bytes): string {
  let s = "";
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return s;
}

function headers(block: string): Map<string, string> {
  return new Map(block.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/).flatMap((line) => {
    // "s": a stray line end inside a line must not send the pattern back over its spaces.
    const m = /^([\w-]+):(.*)$/s.exec(line);
    return m ? [[m[1].toLowerCase(), m[2].trim()] as const] : [];
  }));
}

function decode(body: string, encoding: string): Bytes {
  if (/base64/i.test(encoding)) { try { return latin(atob(body.replace(/[^A-Za-z0-9+/=]/g, ""))); } catch { throw damaged(); } }
  if (/quoted-printable/i.test(encoding)) return latin(body.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, x: string) => String.fromCharCode(parseInt(x, 16))));
  return latin(body);
}

export function mimeParts(text: string, out: Part[] = [], depth = 0): Part[] {
  const cut = /\r?\n\r?\n/.exec(text);
  if (!cut || depth > DEPTH) return out;
  const head = headers(text.slice(0, cut.index)), body = text.slice(cut.index + cut[0].length), type = head.get("content-type") ?? "text/plain";
  const boundary = /boundary="?([^";]+)"?/i.exec(type)?.[1];
  if (/^multipart\//i.test(type) && boundary) {
    for (const piece of body.split(`--${boundary}`).slice(1)) {
      if (piece.startsWith("--") || out.length >= PARTS) break;
      mimeParts(piece.replace(/^[ \t]*\r?\n/, "").replace(/\r?\n$/, ""), out, depth + 1);
    }
    return out;
  }
  out.push({
    type: type.split(";")[0].toLowerCase(), charset: /charset="?([^";]+)"?/i.exec(type)?.[1] ?? "", location: head.get("content-location") ?? "",
    id: (head.get("content-id") ?? "").replace(/^<|>$/g, ""), bytes: decode(body, head.get("content-transfer-encoding") ?? ""),
  });
  return out;
}

const textOf = (p: Part): string => {
  const said = p.charset || /<meta[^>]+charset=["']?([\w-]+)/i.exec(binary(p.bytes.subarray(0, 3000)))?.[1] || "utf-8";
  try { return new TextDecoder(said).decode(p.bytes); } catch { return new TextDecoder().decode(p.bytes); }
};

/** The page with its pictures written into it, and its address where the saved page reader looks for it. */
async function asPage(main: Part, others: Part[], file: File, work: Work): Promise<Converted> {
  const byName = new Map(others.filter((p) => /^image\//i.test(p.type)).flatMap((p) => [[p.location, p], [`cid:${p.id}`, p]] as const));
  const page = new DOMParser().parseFromString(textOf(main), "text/html"), base = main.location;
  for (const img of page.querySelectorAll("img")) {
    const src = img.getAttribute("src") ?? img.getAttribute("data-src") ?? "";
    let at = src;
    try { at = new URL(src, base).href; } catch { /* an address that is only a name */ }
    const found = byName.get(src) ?? byName.get(at);
    img.removeAttribute("srcset");
    img.removeAttribute("data-src");
    // A picture the file doesn't hold is left out: showing it would ask its own site for it.
    if (found) img.setAttribute("src", `data:${found.type};base64,${btoa(binary(found.bytes))}`);
    else if (!/^data:/i.test(src)) img.remove();
    await work.step();
  }
  page.querySelectorAll('picture source, meta[property^="og:image" i], meta[name^="twitter:image" i], link[rel="image_src" i]').forEach((e) => e.remove());
  if (/^https?:\/\//i.test(base)) {
    page.querySelectorAll('link[rel~="canonical" i], meta[property="og:url" i]').forEach((e) => e.remove());
    const link = page.createElement("link");
    link.rel = "canonical";
    link.href = base;
    page.head.append(link);
  }
  return htmlToResult(page.documentElement.outerHTML, file, work);
}

export async function readMhtml(file: File, work: Work): Promise<Converted> {
  if (file.size > FILE_MAX) throw tooLong();
  work.say("Opening the saved page");
  const bytes: Bytes = new Uint8Array(await file.arrayBuffer());
  if (binary(bytes.subarray(0, 8)) === "bplist00") {
    const top = plist(bytes) as { WebMainResource?: Resource; WebSubresources?: Resource[] } | null;
    const part = (r: Resource): Part => ({ type: String(r.WebResourceMIMEType ?? ""), charset: String(r.WebResourceTextEncodingName ?? ""), location: String(r.WebResourceURL ?? ""), id: "", bytes: r.WebResourceData instanceof Uint8Array ? r.WebResourceData as Bytes : new Uint8Array() });
    if (!top?.WebMainResource) throw damaged();
    return asPage(part(top.WebMainResource), (top.WebSubresources ?? []).slice(0, PARTS).map(part), file, work);
  }
  const parts = mimeParts(binary(bytes)), main = parts.find((p) => /^(text\/html|application\/xhtml\+xml)$/.test(p.type));
  if (!main) throw damaged();
  return asPage(main, parts, file, work);
}

interface Resource { WebResourceMIMEType?: unknown; WebResourceTextEncodingName?: unknown; WebResourceURL?: unknown; WebResourceData?: unknown }
