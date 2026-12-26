import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { FetchError } from "./errors";
import { requireLocalRequest } from "./localAccess";
import { database } from "./postgres";

export interface AuthEnv {
  LOCAL_ONLY?: string;
  NEON_DATABASE_URL?: string;
  READER_USAGE_FILE?: string;
  READER_ACCESS_KEY?: string;
  REQUIRE_AUTH?: string;
}

export function checkAuthConfig(env: AuthEnv): void {
  if (env.LOCAL_ONLY === "true") return;
  const key = env.READER_ACCESS_KEY?.trim();
  if ((key && !/^[A-Za-z0-9_-]{32,128}$/.test(key)) || (env.REQUIRE_AUTH === "true" && !key)) {
    throw new FetchError("unauthorized", "The private library access key isn't configured on the server.", 503);
  }
}

const COOKIE = "__Host-paperdesk";
const attributes = "; Path=/; Secure; HttpOnly; SameSite=Strict";
const HOUR = 3600, DAY = 24 * HOUR;
/** A device that isn't remembered is signed in this long; a remembered one that long after it was last renewed. */
const ONCE = 12 * HOUR, REMEMBERED = 30 * DAY;
/** With less than this left, a remembered session that is used is given a new end. */
const RENEW = 21 * DAY;
/** Marks the token of a remembered session. It is part of the digest, so it can't be added afterwards. */
const MARK = "r.";
const sessionCookie = (token: string, remember: boolean) => COOKIE + "=" + token + attributes + (remember ? "; Max-Age=" + REMEMBERED : "");
const unauthorized = () => new FetchError("unauthorized", "Sign in to Paperdesk to continue.");

function checkPassword(request: Request, expected: string) {
  const supplied = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get("authorization") || "")?.[1] || "";
  const hash = (value: string) => createHash("sha256").update(value).digest();
  if (!timingSafeEqual(hash(expected), hash(supplied))) throw unauthorized();
}

// Require a non-simple header on every cookie-authorized request. The API never grants CORS.
function checkBrowser(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (request.headers.get("x-paperdesk") !== "1" || (site && site !== "same-origin")) throw unauthorized();
}

// Store only a digest. Rotating the Railway key invalidates every session.
function digest(token: string, key: string) {
  return createHmac("sha256", key).update("paperdesk-session:" + token).digest("hex");
}
function sessionToken(request: Request) {
  const cookie = request.headers.get("cookie")?.split(";").map(part => part.trim()).find(part => part.startsWith(COOKIE + "="));
  const token = cookie?.slice(COOKIE.length + 1);
  return token && /^(r\.)?[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

async function findSession(request: Request, env: AuthEnv, key: string) {
  checkBrowser(request);
  const token = sessionToken(request);
  if (!token || !env.NEON_DATABASE_URL) throw unauthorized();
  const sql = database(env.NEON_DATABASE_URL), id = digest(token, key);
  const [row] = await sql`SELECT expires FROM reader_sessions WHERE id = ${id} AND expires > ${Date.now()}`;
  if (!row) throw unauthorized();
  return { sql, id, token, expires: Number(row.expires) };
}

/** The app asks this when it starts. A remembered device stays signed in while it is used. */
async function checkSession(request: Request, env: AuthEnv, key: string) {
  const { sql, id, token, expires } = await findSession(request, env, key);
  const left = expires - Date.now();
  // Sessions from before the mark: more than twelve hours left is only possible for a remembered one.
  const remember = token.startsWith(MARK) || left > ONCE * 1000;
  if (!remember || left >= RENEW * 1000) return { expires };
  const until = Date.now() + REMEMBERED * 1000;
  await sql`UPDATE reader_sessions SET expires = ${until} WHERE id = ${id}`;
  return { expires: until, cookie: sessionCookie(token, true) };
}

export async function browserSession(request: Request, env: AuthEnv, action: "login" | "check" | "logout") {
  const key = env.READER_ACCESS_KEY?.trim();
  if (env.LOCAL_ONLY === "true" || !key || !env.NEON_DATABASE_URL) throw unauthorized();
  checkBrowser(request);
  if (action === "check") return checkSession(request, env, key);
  const sql = database(env.NEON_DATABASE_URL);
  const old = sessionToken(request), previous = old ? digest(old, key) : null;
  if (action === "logout") {
    if (previous) await sql`DELETE FROM reader_sessions WHERE id = ${previous}`;
    return { expires: 0, cookie: COOKIE + "=" + attributes + "; Max-Age=0" };
  }
  // A session can never mint another session without supplying the password.
  checkPassword(request, key);
  const remember = request.headers.get("x-paperdesk-remember") === "1";
  const expires = Date.now() + (remember ? REMEMBERED : ONCE) * 1000;
  const token = (remember ? MARK : "") + randomBytes(32).toString("base64url");
  await sql.begin(async tx => {
    await tx`DELETE FROM reader_sessions WHERE expires <= ${Date.now()} OR id = ${previous}`;
    await tx`INSERT INTO reader_sessions (id, expires) VALUES (${digest(token, key)}, ${expires})`;
  });
  return { expires, cookie: sessionCookie(token, remember) };
}

export async function requireUser(request: Request, env: AuthEnv): Promise<void> {
  checkAuthConfig(env);
  if (env.LOCAL_ONLY === "true") { requireLocalRequest(request); return; }
  const expected = env.READER_ACCESS_KEY?.trim();
  if (!expected) return; // Local development only. Deployed adapters require a private key.
  // The localhost sync bridge still authenticates directly, without browser cookies.
  if (request.headers.has("authorization")) return checkPassword(request, expected);
  await findSession(request, env, expected);
}

export const resetAuthCache = () => {}; // Credentials are checked on every request.
