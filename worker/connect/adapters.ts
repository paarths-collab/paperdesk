// Telegram and Discord: the words that go out to them, and what comes in from the person's own bot or application.
// Both listen to one person only, the one who sent the six-digit code shown in Settings.
import { createPublicKey, randomInt, verify } from "node:crypto";
import { fail, json, readLimited } from "../inbox/request";
import { doors, findDoor, openDoor, removeDoor, sha256, MAX_LETTER, type Door } from "../inbox/store";
import type { Env } from "../index";
import { publicFetch } from "../publicFetch";
import { accept, tidy } from "./incoming";
import { random, sameText, seal, secretsKeyOf, unseal } from "./keys";
import { update, type OutEvent } from "./outgoing";

// ── Going out ──

const words = (e: OutEvent) => {
  const d = e.data as { text?: string; note?: string; title?: string; url?: string };
  const about = { "highlight.created": "", "item.saved": "Saved", "item.finished": "Finished", "task.created": "To do", "task.done": "Done", "day.review": "Today", test: "A test from Paperdesk" }[e.type];
  return { about, text: d.text ?? "", note: d.note ?? "", title: d.title ?? "", url: d.url ?? "" };
};
const cut = (s: string, most: number) => (s.length > most ? s.slice(0, most - 1) + "…" : s);
const html = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function telegramMessage(e: OutEvent): string {
  const w = words(e);
  // Cut before escaping, with room for what escaping adds.
  return [w.about, w.text && `<blockquote>${html(cut(w.text, 2500))}</blockquote>`, html(cut(w.note, 500)), w.url ? `<a href="${html(w.url.slice(0, 500)).replace(/"/g, "&quot;")}">${html(cut(w.title || "Link", 200))}</a>` : html(cut(w.title, 200))].filter(Boolean).join("\n");
}
export function discordMessage(e: OutEvent) {
  const w = words(e);
  const lines = [w.about, w.text && "> " + cut(w.text, 1300).replace(/\n/g, "\n> "), cut(w.note, 300), [cut(w.title, 150), w.url.slice(0, 200)].filter(Boolean).join(": ")];
  return { content: cut(lines.filter(Boolean).join("\n"), 2000), allowed_mentions: { parse: [] as string[] } };
}

// ── Connecting ──

const code = () => String(randomInt(1_000_000)).padStart(6, "0");
type Fetch = typeof publicFetch;
const call = async (fetcher: Fetch, url: string, body?: unknown, headers: Record<string, string> = {}, method = "POST") => {
  const response = await fetcher(url, { method, headers: { "content-type": "application/json", ...headers }, ...(body !== undefined && { body: JSON.stringify(body) }), signal: AbortSignal.timeout(10_000) });
  return { ok: response.ok, data: (await response.json().catch(() => null)) as { ok?: boolean; result?: Record<string, unknown> } | null };
};
const telegram = (token: string, method: string) => `https://api.telegram.org/bot${token}/${method}`;
const byType = async (connection: string, type: string): Promise<Door | undefined> => (await doors(connection, "hook")).find((d) => d.data.type === type);

export async function connectTelegram(connection: string, secretsKey: string, token: string, origin: string, events: string[], fetcher: Fetch = publicFetch): Promise<{ code: string; bot: string } | string> {
  if (!/^\d{5,20}:[\w-]{30,80}$/.test(token)) return "That doesn’t look like a bot token. @BotFather gives it when you make a bot.";
  const me = await call(fetcher, telegram(token, "getMe"));
  if (!me.data?.ok) return "Telegram doesn’t know that token.";
  await disconnectTelegram(connection, secretsKey, fetcher);
  const path = random(), secret = random(32), pair = code(), bot = String(me.data.result?.username ?? "");
  const door = await openDoor(connection, { kind: "hook", lookup: "tg:" + sha256(path), label: "Telegram", data: { type: "telegram", events, sealed: true, token: seal(token, secretsKey), secret: sha256(secret), code: pair, wrong: 0, chat: 0, bot, log: [], done: [] } });
  const set = await call(fetcher, telegram(token, "setWebhook"), { url: `${origin}/api/in/telegram/${path}`, secret_token: secret, allowed_updates: ["message"] });
  if (!set.data?.ok) { await removeDoor(connection, door.id); return "Telegram couldn’t be told where to send. It needs Paperdesk on a public https address."; }
  return { code: pair, bot };
}
export async function disconnectTelegram(connection: string, secretsKey: string | undefined, fetcher: Fetch = publicFetch): Promise<void> {
  const door = await byType(connection, "telegram");
  if (!door) return;
  // Forgotten here whatever Telegram answers: without the door nothing it sends is taken.
  if (secretsKey) { try { await call(fetcher, telegram(unseal(String(door.data.token), secretsKey), "deleteWebhook"), { drop_pending_updates: true }); } catch { /* unreachable */ } }
  await removeDoor(connection, door.id);
}

export async function connectDiscord(connection: string, input: { applicationId: string; publicKey: string; botToken: string }, origin: string, fetcher: Fetch = publicFetch): Promise<{ code: string; url: string } | string> {
  if (!/^\d{15,22}$/.test(input.applicationId) || !/^[0-9a-f]{64}$/i.test(input.publicKey) || !/^[\w.-]{40,120}$/.test(input.botToken)) return "Check the three values: application id, public key and bot token, from Discord’s developer portal.";
  const where = { integration_types: [0, 1], contexts: [0, 1, 2] };
  // The bot token is used for this one call and not kept.
  const made = await call(fetcher, `https://discord.com/api/v10/applications/${input.applicationId}/commands`, [
    { name: "save", type: 1, description: "Save a link or some words to Paperdesk", options: [{ type: 3, name: "what", description: "A link, some words, or the code from Settings", required: true }], ...where },
    { name: "Save to Paperdesk", type: 3, ...where },
  ], { authorization: "Bot " + input.botToken }, "PUT");
  if (!made.ok) return "Discord didn’t take the commands. Check the application id and bot token.";
  await disconnectDiscord(connection);
  const path = random(), pair = code();
  await openDoor(connection, { kind: "hook", lookup: "dc:" + sha256(path), label: "Discord", data: { type: "discord-in", publicKey: input.publicKey.toLowerCase(), code: pair, wrong: 0, user: "" } });
  return { code: pair, url: `${origin}/api/in/discord/${path}` };
}
export async function disconnectDiscord(connection: string): Promise<void> {
  const door = await byType(connection, "discord-in");
  if (door) await removeDoor(connection, door.id);
}

// ── Coming in ──

const KINDS = /\.(epub|pdf|docx)$/i;
const linkOnly = (text: string) => /^\s*https?:\/\/\S+\s*$/i.test(text);
const save = async (connection: string, door: Door, key: string, sent: Record<string, unknown>) => {
  const item = tidy(sent);
  if (!item) return "There is nothing here to save.";
  const r = await accept(connection, door, key, {}, new TextEncoder().encode(JSON.stringify(item)));
  return r.state === "kept" || r.state === "repeat" ? "Saved" : "Paperdesk can’t take more just now. Try later.";
};
async function saveFile(connection: string, door: Door, key: string, name: string, url: string, fetcher: Fetch): Promise<string> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) return "The file couldn’t be fetched.";
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > MAX_LETTER) return "That file is larger than 10 MB.";
  const r = await accept(connection, door, key, { file: name.slice(0, 200) }, bytes);
  return r.state === "kept" || r.state === "repeat" ? "Saved" : "Paperdesk can’t take more just now. Try later.";
}

/** Pairs the first who sends the code. Ten wrong tries and the code is void. */
async function pair(connection: string, door: Door, field: "chat" | "user", value: number | string, sent: string): Promise<boolean> {
  let paired = false;
  await update(connection, door.id, (data) => {
    if (data[field]) return null;
    if (Number(data.wrong) >= 10 || !sameText(sent, String(data.code))) return { ...data, wrong: Number(data.wrong) + 1 };
    paired = true;
    return { ...data, [field]: value, code: "" };
  });
  return paired;
}

interface TelegramUpdate { update_id?: number; message?: { chat?: { id?: number; type?: string }; text?: string; caption?: string; entities?: { type: string; offset: number; length: number; url?: string }[]; caption_entities?: { type: string; offset: number; length: number; url?: string }[]; document?: { file_id: string; file_name?: string; file_size?: number } } }

async function fromTelegram(connection: string, door: Door, update_: TelegramUpdate, token: string, fetcher: Fetch): Promise<string> {
  const m = update_.message!, chat = m.chat!.id!, key = "tg:" + update_.update_id;
  const text = m.text ?? m.caption ?? "";
  if (!door.data.chat) return (await pair(connection, door, "chat", chat, text.replace(/^\/start\s+/, "").trim())) ? "Paired. Send me a link, some words or a book." : "Send me the six-digit code from Paperdesk’s Settings.";
  if (door.data.chat !== chat) return "";
  if (m.document) {
    const { file_id, file_name = "file", file_size = 0 } = m.document;
    if (!KINDS.test(file_name)) return "Paperdesk takes EPUB, PDF and Word files.";
    if (file_size > MAX_LETTER) return "That file is larger than 10 MB. Add it in Paperdesk itself.";
    const found = await call(fetcher, telegram(token, "getFile"), { file_id });
    const path = found.data?.result?.file_path;
    if (typeof path !== "string") return "The file couldn’t be fetched.";
    return saveFile(connection, door, key, file_name, `https://api.telegram.org/file/bot${token}/${path}`, fetcher);
  }
  const link = (m.entities ?? m.caption_entities ?? []).map((e) => e.url ?? (e.type === "url" ? text.slice(e.offset, e.offset + e.length) : "")).find(Boolean);
  const url = link && !/^https?:/i.test(link) ? "https://" + link : link;
  // A short note around a link is a link; a long forwarded post is its own words.
  return save(connection, door, key, url && text.length - link!.length < 280 ? { url } : linkOnly(text) ? { url: text.trim() } : { text, url });
}

interface Interaction {
  id?: string; type?: number; member?: { user?: { id?: string } }; user?: { id?: string };
  data?: { type?: number; name?: string; target_id?: string; options?: { name: string; value: string }[]; resolved?: { messages?: Record<string, { content?: string; attachments?: { filename: string; url: string; size: number }[] }> } };
}
const reply = (content: string) => json({ type: 4, data: { content, flags: 64, allowed_mentions: { parse: [] } } });

export function discordGenuine(headers: Headers, body: Uint8Array, publicKey: string, now = Date.now()): boolean {
  const signature = headers.get("x-signature-ed25519") ?? "", time = headers.get("x-signature-timestamp") ?? "";
  if (!/^[0-9a-f]{128}$/i.test(signature) || !/^\d+$/.test(time) || Math.abs(now / 1000 - Number(time)) > 300) return false;
  const key = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(publicKey, "hex")]), format: "der", type: "spki" });
  return verify(null, Buffer.concat([Buffer.from(time), body]), key, Buffer.from(signature, "hex"));
}

async function fromDiscord(connection: string, door: Door, i: Interaction, fetcher: Fetch): Promise<Response> {
  const user = i.member?.user?.id ?? i.user?.id ?? "", key = "dc:" + i.id;
  const what = i.data?.options?.find((o) => o.name === "what")?.value?.trim() ?? "";
  if (!door.data.user) return reply(i.data?.name === "save" && (await pair(connection, door, "user", user, what)) ? "Paired. Use /save, or right-click a message, Apps, Save to Paperdesk." : "First run /save with the six-digit code from Paperdesk’s Settings.");
  if (door.data.user !== user) return reply("This only listens to the person who connected it.");
  if (i.data?.type === 1) return reply(await save(connection, door, key, linkOnly(what) ? { url: what } : { text: what }));
  const message = i.data?.resolved?.messages?.[i.data.target_id ?? ""];
  const file = message?.attachments?.find((a) => KINDS.test(a.filename) && a.size <= MAX_LETTER && /^https:\/\/(cdn|media)\.discordapp\.(com|net)\//.test(a.url));
  if (file) {
    // Discord wants an answer within three seconds: the file is fetched after it.
    void saveFile(connection, door, key, file.filename, file.url, fetcher).catch(() => console.error("connect: a file from Discord couldn't be fetched"));
    return reply("Saving the file.");
  }
  const content = message?.content ?? "", url = /https?:\/\/[^\s<>]+/.exec(content)?.[0];
  return reply(await save(connection, door, key, url && content.length - url.length < 280 ? { url } : { text: content, url }));
}

export async function handleBotIn(request: Request, env: Env, fetcher: Fetch = publicFetch): Promise<Response> {
  const found = /^\/api\/in\/(telegram|discord)\/([\w-]{20,64})$/.exec(new URL(request.url).pathname);
  const connection = env.NEON_DATABASE_URL;
  if (request.method !== "POST" || !found || !connection) return fail("Not found.", 404);
  try {
    const [, service, path] = found;
    const door = await findDoor(connection, "hook", (service === "telegram" ? "tg:" : "dc:") + sha256(path));
    if (!door) return fail("Not found.", 404);
    const bytes = await readLimited(request, 200_000);
    if (!bytes) return fail("Too large.", 413);
    if (service === "discord") {
      if (!discordGenuine(request.headers, bytes, String(door.data.publicKey))) return fail("Not allowed.", 401);
      const i = JSON.parse(new TextDecoder().decode(bytes)) as Interaction;
      return i.type === 1 ? json({ type: 1 }) : i.type === 2 ? await fromDiscord(connection, door, i, fetcher) : reply("That isn’t something Paperdesk does.");
    }
    const given = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
    const secretsKey = secretsKeyOf(env.READER_SECRETS_KEY);
    if (!sameText(sha256(given), String(door.data.secret)) || !secretsKey) return fail("Not allowed.", 401);
    const update_ = JSON.parse(new TextDecoder().decode(bytes)) as TelegramUpdate;
    if (update_.message?.chat?.type !== "private" || typeof update_.message.chat.id !== "number") return json({ ok: true });
    const token = unseal(String(door.data.token), secretsKey);
    const answer = await fromTelegram(connection, door, update_, token, fetcher);
    // The answer goes back as this request's reply, which Telegram carries out as a call.
    return answer ? json({ method: "sendMessage", chat_id: update_.message.chat.id, text: answer }) : json({ ok: true });
  } catch {
    console.error("connect: a message from a bot couldn't be taken in");
    return fail("Try again later.", 503);
  }
}
