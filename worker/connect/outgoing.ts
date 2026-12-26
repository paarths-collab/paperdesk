// Messages to another service, signed by the Standard Webhooks rules. The server sends them (the page may not), only
// to public https addresses checked at the moment of connecting, follows no redirect, and tries three times. The log
// holds status and time, never what was sent. Tokens and addresses with secrets in them are sealed.
import { createHmac, randomBytes } from "node:crypto";
import { database } from "../postgres";
import { doors, openDoor, removeDoor, sha256, type Door } from "../inbox/store";
import { publicFetch } from "../publicFetch";
import { discordMessage, telegramMessage } from "./adapters";
import { random, seal, unseal } from "./keys";

export const EVENTS = ["highlight.created", "item.saved", "item.finished", "task.created", "task.done", "day.review"] as const;
export type EventName = (typeof EVENTS)[number] | "test";
export interface OutEvent { id: string; type: EventName; at: number; data: Record<string, unknown> }
export interface Sent { at: number; event: string; status: number; tries: number }
export const MAX_HOOKS = 5;
const GAPS = [5_000, 30_000];

export const sign = (secret: string, id: string, time: number, body: string) =>
  "v1," + createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${time}.${body}`, "utf8").digest("base64");

export const eventNames = (input: unknown): string[] => (Array.isArray(input) ? EVENTS.filter((e) => input.includes(e)) : []);

/** The doors that send messages out. */
export const hooks = async (connection: string): Promise<Door[]> => (await doors(connection, "hook")).filter((d) => d.data.type !== "discord-in");

export async function makeHook(connection: string, type: "webhook" | "discord", url: string, events: string[], secretsKey?: string): Promise<{ door: Door; secret: string } | null> {
  if ((await hooks(connection)).length >= MAX_HOOKS) return null;
  const secret = type === "webhook" ? "whsec_" + randomBytes(32).toString("base64") : "";
  const keep = (v: string) => (secretsKey ? seal(v, secretsKey) : v);
  const door = await openDoor(connection, { kind: "hook", lookup: random(), label: type === "discord" ? "Discord" : new URL(url).hostname, data: { type, events, url: keep(url), secret: keep(secret), sealed: !!secretsKey, log: [], done: [] } });
  return { door, secret };
}

/** Changes a door's data with nobody else in between (deliveries finish at their own times). */
export async function update(connection: string, id: string, change: (data: Record<string, unknown>) => Record<string, unknown> | null): Promise<boolean> {
  return database(connection).begin(async (sql) => {
    const [row] = await sql`SELECT data FROM reader_doors WHERE id = ${id} FOR UPDATE`;
    const next = row && change(row.data);
    if (next) await sql`UPDATE reader_doors SET data = ${sql.json(next as never)} WHERE id = ${id}`;
    return !!next;
  });
}

export interface Sending { fetch: typeof publicFetch; sleep(ms: number): Promise<void>; now(): number }
export const SENDING: Sending = { fetch: publicFetch, sleep: (ms) => new Promise((done) => { setTimeout(done, ms).unref?.(); }), now: Date.now };

function request(door: Door, event: OutEvent, now: number, secretsKey?: string): { url: string; init: RequestInit } | null {
  const data = door.data as { type: string; url?: string; secret?: string; token?: string; chat?: number; sealed?: boolean };
  const open = (v: string | undefined) => (v && data.sealed ? unseal(v, secretsKey ?? "") : v ?? "");
  const post = (url: string, body: string, headers: Record<string, string> = {}) => ({ url, init: { method: "POST", headers: { "content-type": "application/json", "user-agent": "Paperdesk", ...headers }, body } });
  if (data.type === "telegram") return data.chat && secretsKey ? post(`https://api.telegram.org/bot${open(data.token)}/sendMessage`, JSON.stringify({ chat_id: data.chat, parse_mode: "HTML", text: telegramMessage(event) })) : null;
  if (data.type === "discord") return post(open(data.url), JSON.stringify(discordMessage(event)));
  const body = JSON.stringify({ type: event.type, timestamp: new Date(event.at).toISOString(), data: event.data });
  const time = Math.floor(now / 1000), id = "msg_" + sha256(door.id + event.id).slice(0, 24);
  return post(open(data.url), body, { "webhook-id": id, "webhook-timestamp": String(time), "webhook-signature": sign(open(data.secret), id, time, body) });
}

/** Sends one event through one door, with retries. Stops when the door has been removed meanwhile. */
export async function deliver(connection: string, id: string, event: OutEvent, secretsKey: string | undefined, sending: Sending = SENDING): Promise<Sent | null> {
  let last: Sent | null = null;
  for (let tries = 1; tries <= GAPS.length + 1; tries++) {
    if (tries > 1) await sending.sleep(GAPS[tries - 2]);
    const door = (await hooks(connection)).find((d) => d.id === id);
    if (!door) return null;
    let status = 0;
    try {
      const to = request(door, event, sending.now(), secretsKey);
      if (!to) return null;
      if (!/^https:\/\//i.test(to.url)) throw new Error("not https");
      const response = await sending.fetch(to.url, { ...to.init, signal: AbortSignal.timeout(10_000) });
      status = response.status;
      await response.body?.cancel().catch(() => {});
    } catch { /* no answer: status 0 */ }
    last = { at: sending.now(), event: event.type, status, tries };
    if (status >= 200 && status < 300) break;
    // The other side says this will never work.
    if (status === 404 || status === 410) break;
  }
  if (last) await update(connection, id, (data) => ({ ...data, log: [last, ...((data.log as Sent[]) ?? [])].slice(0, 20) }));
  return last;
}

/** Sends events to every door that asked for their kind. An event a door has had is not sent again. */
export async function send(connection: string, events: OutEvent[], secretsKey: string | undefined, sending: Sending = SENDING): Promise<void> {
  for (const door of await hooks(connection)) {
    for (const event of events) {
      if (!(door.data.events as string[])?.includes(event.type)) continue;
      let fresh = false;
      await update(connection, door.id, (data) => {
        const done = (data.done as string[]) ?? [];
        fresh = !done.includes(event.id);
        return fresh ? { ...data, done: [...done, event.id].slice(-300) } : null;
      });
      if (fresh) await deliver(connection, door.id, event, secretsKey, sending);
    }
  }
}

export async function removeHook(connection: string, id: string): Promise<void> {
  if ((await doors(connection, "hook")).some((d) => d.id === id)) await removeDoor(connection, id);
}
