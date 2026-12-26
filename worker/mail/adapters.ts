// One entry for each mail service: is this request really from it, and which letter does it carry? Each checks the
// untouched bytes before anything reads them. Nothing of a letter is looked at beyond its first header lines.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { publicFetch } from "../publicFetch";

export interface Incoming {
  /** Where the service was asked to deliver it: the envelope, never the To: line. */
  to: string;
  raw: Uint8Array;
  /** Did the sender's domain vouch for it (DMARC)? Left out when the service doesn't say. */
  checked?: boolean;
}
export interface MailEnv { MAIL_INBOUND_SECRET?: string; MAIL_DOMAIN?: string; MAIL_PROVIDER?: string; MAIL_API_KEY?: string }
/** "refused": not from the service. "ignored": genuine, but no letter in it. */
export type Read = Incoming | "refused" | "ignored";
export interface Adapter {
  /** The most a request of this service may be: its own wrapping around a letter of 10 MB. */
  limit: number;
  /** For a service that proves itself by its headers alone: asked before the body is read. */
  may?(headers: Headers, env: MailEnv): boolean;
  read(headers: Headers, body: Uint8Array, env: MailEnv, now: number): Promise<Read>;
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && timingSafeEqual(a, b);
const fresh = (seconds: string, now: number) => /^\d{9,11}$/.test(seconds) && Math.abs(now / 1000 - Number(seconds)) <= 300;
const asJson = (bytes: Uint8Array): Record<string, unknown> => { try { return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>; } catch { return {}; } };

/** The header lines of a letter, unfolded, as [name, value]. */
export function headerLines(raw: Uint8Array): [string, string][] {
  const head = new TextDecoder().decode(raw.subarray(0, 100_000)).split(/\r?\n\r?\n/)[0];
  return head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/).flatMap((line) => {
    const i = line.indexOf(":");
    return i > 0 ? [[line.slice(0, i).toLowerCase(), line.slice(i + 1).trim()] as [string, string]] : [];
  });
}

/** The parts of an Authentication-Results line, cut at each ";" that stands outside quotes and comments. Comments are
 *  left out, and so is what stands in quotes: the sender chooses some of those words. */
function resultsOf(line: string): string[] {
  const parts = [""];
  let quoted = false, depth = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "\\" && (quoted || depth)) i++;
    else if (quoted) quoted = c !== '"';
    else if (c === "(") depth++;
    else if (depth) { if (c === ")") depth--; }
    else if (c === '"') quoted = true;
    else if (c === ";") parts.push("");
    else parts[parts.length - 1] += c;
  }
  return parts.map((s) => s.trim());
}

/** Cloudflare puts its verdict first; a sender can only add others below it. Of that, only the first DMARC result counts. */
export function cloudflareChecked(raw: Uint8Array): boolean {
  const first = headerLines(raw).find(([k]) => k === "authentication-results")?.[1] ?? "";
  const [id, ...parts] = resultsOf(first);
  return id.split(/\s+/)[0].toLowerCase() === "mx.cloudflare.net" && /^dmarc\s*=\s*pass(\s|$)/i.test(parts.find((p) => /^dmarc\s*=/i.test(p)) ?? "");
}

/** The signature of our own small Cloudflare Worker (services/mail-worker). */
export const signature = (secret: string, time: string, envelope: string, body: Uint8Array) =>
  createHmac("sha256", secret).update(`v1.${time}.${envelope}.${createHash("sha256").update(body).digest("hex")}`).digest("hex");

const cloudflare: Adapter = {
  limit: 10_000_000,
  async read(headers, body, env, now) {
    const time = headers.get("x-inbound-timestamp") ?? "", envelope = headers.get("x-inbound-envelope") ?? "";
    const given = /^v1=([0-9a-f]{64})$/.exec(headers.get("x-inbound-signature") ?? "")?.[1];
    if (!given || !envelope || !fresh(time, now) || !same(Buffer.from(given), Buffer.from(signature(env.MAIL_INBOUND_SECRET!, time, envelope, body)))) return "refused";
    const to = asJson(Buffer.from(envelope, "base64url")).to;
    return typeof to === "string" ? { to, raw: body, checked: cloudflareChecked(body) } : "ignored";
  },
};

/** Svix, which Resend signs with: HMAC over "id.time.body". */
export function svixGenuine(headers: Headers, body: Uint8Array, secret: string, now: number): boolean {
  const id = headers.get("svix-id"), time = headers.get("svix-timestamp") ?? "";
  if (!id || !fresh(time, now)) return false;
  const want = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${time}.`).update(body).digest();
  return (headers.get("svix-signature") ?? "").split(" ").some((part) => part.startsWith("v1,") && same(Buffer.from(part.slice(3), "base64"), want));
}

async function fetched(url: string, init: RequestInit, limit: number): Promise<Uint8Array> {
  const response = await publicFetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  if (!response.ok || !response.body) throw new Error("mail service answered " + response.status);
  const pieces: Uint8Array[] = [];
  let size = 0;
  for await (const piece of response.body as unknown as AsyncIterable<Uint8Array>) {
    if ((size += piece.length) > limit) throw Object.assign(new Error("too large"), { status: 413 });
    pieces.push(piece);
  }
  return Buffer.concat(pieces);
}

/** Resend only says that a letter came; the letter is then asked for. */
const resend: Adapter = {
  limit: 1_000_000,
  async read(headers, body, env, now) {
    if (!svixGenuine(headers, body, env.MAIL_INBOUND_SECRET!, now)) return "refused";
    const event = asJson(body), data = (event.data ?? {}) as { email_id?: string };
    if (event.type !== "email.received" || !/^[\w-]{8,64}$/.test(data.email_id ?? "") || !env.MAIL_API_KEY) return "ignored";
    const mail = asJson(await fetched(`https://api.resend.com/emails/receiving/${data.email_id}?html_format=cid`, { headers: { authorization: "Bearer " + env.MAIL_API_KEY } }, 30_000_000)) as
      { raw?: { download_url?: string }; received_for?: string[]; to?: string[]; cc?: string[]; bcc?: string[]; authentication?: { dmarc?: string } | null };
    const to = [mail.received_for, mail.to, mail.cc, mail.bcc].flatMap((x) => x ?? []).map((a) => /[^\s<>]+@[^\s<>]+/.exec(a)?.[0] ?? "").find((a) => a.toLowerCase().endsWith("@" + env.MAIL_DOMAIN!.toLowerCase()));
    if (!to || !mail.raw?.download_url?.startsWith("https://")) return "ignored";
    return { to, raw: await fetched(mail.raw.download_url, {}, 10_000_000), checked: mail.authentication ? mail.authentication.dmarc === "pass" : undefined };
  },
};

/** Postmark signs nothing: the webhook's address carries a name and the shared secret as its password. */
const postmarkMay = (headers: Headers, env: MailEnv): boolean => {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return same(digest(headers.get("authorization") ?? ""), digest("Basic " + Buffer.from("paperdesk:" + env.MAIL_INBOUND_SECRET).toString("base64")));
};
const postmark: Adapter = {
  limit: 30_000_000,
  may: postmarkMay,
  async read(headers, body, env) {
    if (!postmarkMay(headers, env)) return "refused";
    const data = asJson(body);
    if (typeof data.OriginalRecipient !== "string" || typeof data.RawEmail !== "string") return "ignored";
    return { to: data.OriginalRecipient, raw: Buffer.from(data.RawEmail, "utf8") };
  },
};

export const ADAPTERS: Record<string, Adapter> = { cloudflare, resend, postmark };
