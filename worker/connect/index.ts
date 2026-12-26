// What the person's own devices ask about "other apps" (Settings, Connect other apps). Signed in, like every route
// that isn't meant for the outside.
//   GET    /api/connect                       what there is
//   POST   /api/connect/key {label}           → the key, this once        DELETE /api/connect/key?id=
//   POST   /api/connect/feed {choice, home}   → a new address's key       DELETE /api/connect/feed
//   POST   /api/connect/items {items}         the highlights for the feed
//   POST   /api/connect/hook {type, url, events}                          DELETE /api/connect/hook?id=
//   POST   /api/connect/test {id}
//   POST   /api/connect/events {events}       what happened, to be sent on
//   POST   /api/connect/telegram {token, origin, events}                  DELETE /api/connect/telegram
//   POST   /api/connect/discord {applicationId, publicKey, botToken, origin}   DELETE /api/connect/discord
//   DELETE /api/connect                       everything the server holds for other apps
import { requireUser } from "../auth";
import { forward } from "../forward";
import type { Env } from "../index";
import { fail, json, jsonBody } from "../inbox/request";
import { doors, removeDoor } from "../inbox/store";
import { checkUrl } from "../urlCheck";
import { connectDiscord, connectTelegram, disconnectDiscord, disconnectTelegram } from "./adapters";
import { choiceOf, fillFeed, makeFeed, removeFeed, theFeed, type Choice } from "./feed";
import { makeKey, withdraw } from "./keys";
import { deliver, eventNames, EVENTS, hooks, makeHook, removeHook, send, type OutEvent, type Sent } from "./outgoing";

const str = (v: unknown, most = 500) => (typeof v === "string" ? v.trim().slice(0, most) : "");
/** A public https address, as far as its name tells (who it really is, is checked again when connecting). */
function publicHttps(value: unknown): string {
  try { const u = checkUrl(str(value, 2000)); return u.protocol === "https:" ? u.href : ""; } catch { return ""; }
}
const originOf = (value: unknown) => { const u = publicHttps(value); return u ? new URL(u).origin : ""; };

async function overview(connection: string, secrets: boolean) {
  const all = await doors(connection), feed = await theFeed(connection);
  const bot = (type: string) => all.find((d) => d.kind === "hook" && d.data.type === type);
  const dc = bot("discord-in"), tg = bot("telegram");
  return {
    available: true, secrets,
    keys: all.filter((d) => d.kind === "key").map((d) => ({ id: d.id, label: d.label, used: d.used })),
    feed: feed ? { choice: feed.data.choice as Choice, used: feed.used } : null,
    // Addresses and secrets never go back to the page.
    hooks: (await hooks(connection)).map((d) => ({ id: d.id, type: d.data.type as string, label: d.label, events: d.data.events as string[], log: (d.data.log as Sent[]) ?? [] })),
    telegram: tg ? { id: tg.id, bot: tg.data.bot as string, paired: !!tg.data.chat, code: tg.data.code as string } : null,
    discord: dc ? { paired: !!dc.data.user, code: dc.data.code as string } : null,
  };
}

function eventsOf(input: unknown, now: number): OutEvent[] {
  return (Array.isArray(input) ? input : []).slice(0, 50).flatMap((e: Record<string, unknown>) => {
    const type = EVENTS.find((x) => x === e?.type), id = str(e?.id, 120);
    if (!type || !id || !e.data || typeof e.data !== "object" || JSON.stringify(e.data).length > 20_000) return [];
    return [{ id, type, at: Number(e.at) || now, data: e.data as Record<string, unknown> }];
  });
}

export async function handleConnect(request: Request, env: Env): Promise<Response> {
  await requireUser(request, env);
  const url = new URL(request.url), what = url.pathname.slice("/api/connect".length).replace(/^\//, ""), method = request.method;
  if (env.LOCAL_ONLY === "true" && env.READER_SYNC_ORIGIN && env.READER_ACCESS_KEY) return forward(request, env);
  const connection = env.NEON_DATABASE_URL, secretsKey = env.READER_SECRETS_KEY?.trim() || undefined;
  if (env.LOCAL_ONLY === "true" || !connection) return method === "GET" && !what ? json({ available: false }) : fail("Connecting other apps needs a Paperdesk server.", 404);
  if (method === "GET" && !what) return json(await overview(connection, !!secretsKey));
  const id = url.searchParams.get("id") ?? "";
  if (method === "DELETE") {
    if (what === "key") return (await withdraw(connection, id)) ? json({ ok: true }) : fail("That key is gone already.", 404);
    if (what === "feed") await removeFeed(connection);
    else if (what === "hook") await removeHook(connection, id);
    else if (what === "telegram") await disconnectTelegram(connection, secretsKey);
    else if (what === "discord") await disconnectDiscord(connection);
    else if (!what) {
      await disconnectTelegram(connection, secretsKey);
      for (const d of await doors(connection)) if (d.kind !== "mail") await removeDoor(connection, d.id);
    } else return fail("There's no such API route.", 404);
    return json({ ok: true });
  }
  if (method !== "POST") return fail("That method isn't supported here.", 405);
  const body = await jsonBody(request);
  switch (what) {
    case "key": {
      const made = await makeKey(connection, str(body.label, 60) || "My key");
      return made ? json({ key: made.key, id: made.door.id }) : fail("Five keys is the most. Withdraw one first.", 409);
    }
    case "feed": return json({ key: await makeFeed(connection, choiceOf(body.choice), originOf(body.home)) });
    case "items": return (await fillFeed(connection, body.items, body.choice ? choiceOf(body.choice) : undefined)) ? json({ ok: true }) : fail("There is no feed.", 404);
    case "hook": {
      const type = body.type === "discord" ? "discord" : "webhook", to = publicHttps(body.url);
      if (!to) return fail("Give an https address on the public internet.", 400);
      if (type === "discord" && !/^https:\/\/(canary\.|ptb\.)?discord(app)?\.com\/api\/webhooks\//.test(to)) return fail("Paste the webhook address Discord gives for a channel.", 400);
      if (type === "discord" && !secretsKey) return fail("This server can’t keep tokens safely yet (READER_SECRETS_KEY isn’t set).", 409);
      const events = eventNames(body.events);
      if (!events.length) return fail("Choose what to send.", 400);
      const made = await makeHook(connection, type, to, events, secretsKey);
      return made ? json({ id: made.door.id, secret: made.secret }) : fail("Five is the most. Remove one first.", 409);
    }
    case "test": {
      const sent = await deliver(connection, str(body.id), { id: "test-" + Date.now(), type: "test", at: Date.now(), data: { text: "If you can read this, it works." } }, secretsKey, { fetch: (await import("../publicFetch")).publicFetch, sleep: async () => {}, now: Date.now });
      return sent ? json({ status: sent.status }) : fail("It isn’t ready to be tried yet.", 409);
    }
    case "events": {
      // Sending takes as long as the other side likes, so the answer doesn't wait for it.
      void send(connection, eventsOf(body.events, Date.now()), secretsKey).catch(() => console.error("connect: messages couldn't be sent"));
      return json({ ok: true }, 202);
    }
    case "telegram": {
      if (!secretsKey) return fail("This server can’t keep tokens safely yet (READER_SECRETS_KEY isn’t set).", 409);
      const origin = originOf(body.origin);
      if (!origin) return fail("Telegram needs Paperdesk on a public https address.", 400);
      const made = await connectTelegram(connection, secretsKey, str(body.token, 120), origin, eventNames(body.events));
      return typeof made === "string" ? fail(made, 400) : json(made);
    }
    case "discord": {
      const origin = originOf(body.origin);
      if (!origin) return fail("Discord needs Paperdesk on a public https address.", 400);
      const made = await connectDiscord(connection, { applicationId: str(body.applicationId, 30), publicKey: str(body.publicKey, 70), botToken: str(body.botToken, 130) }, origin);
      return typeof made === "string" ? fail(made, 400) : json(made);
    }
    default: return fail("There's no such API route.", 404);
  }
}
