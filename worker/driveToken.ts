/*
 * /api/import/… — files from Dropbox and Google Drive.
 *   GET  config       which of the two the owner has set up (the Dropbox app key and Google client id are public)
 *   POST drive-token  turns Google's one-time code into a short-lived token for the files the person picked. The client
 *                     secret never leaves the server; the token is not stored and simply runs out. It is never
 *                     revoked: that would take back every permission this Google project has from the person.
 *   GET  file         the file behind a share link (sharedFile.ts)
 */
import { requireUser, type AuthEnv } from "./auth";
import { FetchError } from "./errors";
import { handleSharedFile } from "./sharedFile";

export interface ImportEnv extends AuthEnv {
  DROPBOX_APP_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });
const refuse = (error: string, status: number) => json({ error, code: "bad-url" }, status);
const set = (v: string | undefined) => v?.trim() || null;

async function driveToken(request: Request, env: ImportEnv): Promise<Response> {
  const id = set(env.GOOGLE_CLIENT_ID), secret = set(env.GOOGLE_CLIENT_SECRET);
  if (!id || !secret) return refuse("Google Drive isn’t set up on this Paperdesk.", 404);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return refuse("Send the code as JSON.", 415);
  const raw = await request.text();
  let sent: { code?: unknown; verifier?: unknown; redirectUri?: unknown };
  try { sent = raw.length > 4000 ? {} : JSON.parse(raw); } catch { sent = {}; }
  const { code, verifier, redirectUri } = sent;
  // Google itself checks the address against those the owner registered.
  if (typeof code !== "string" || !code || code.length > 512 || typeof verifier !== "string" || !/^[\w.~-]{43,128}$/.test(verifier)
    || typeof redirectUri !== "string" || !/^https?:\/\/[^/?#]+\/pick\/google\.html$/.test(redirectUri)) return refuse("That request isn’t complete. Start again from Paperdesk.", 400);
  let answer: Response;
  try {
    answer = await fetch(TOKEN_URL, {
      method: "POST", signal: AbortSignal.timeout(15_000), redirect: "error",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: id, client_secret: secret, code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: redirectUri }).toString(),
    });
  } catch { return refuse("Google couldn’t be reached. Try again.", 502); }
  const body = await answer.json().catch(() => null) as { access_token?: unknown; expires_in?: unknown; error?: unknown } | null;
  if (!answer.ok || typeof body?.access_token !== "string") {
    // What Google said may name the project; the person only needs to know what to do.
    return refuse(body?.error === "invalid_grant" ? "Google’s answer had run out. Choose from Google Drive again." : "Google didn’t accept that. The owner of this Paperdesk should check its Google settings.", 400);
  }
  return json({ token: body.access_token, expiresIn: Number(body.expires_in) || 0 });
}

export async function handleImport(request: Request, env: ImportEnv): Promise<Response> {
  const path = new URL(request.url).pathname.slice("/api/import/".length);
  const method = path === "drive-token" ? "POST" : "GET";
  if (!["config", "drive-token", "file"].includes(path)) return refuse("There’s no such API route.", 404);
  if (request.method !== method) return json({ error: "That method isn't supported here.", code: "bad-url" }, 405, { allow: method });
  if (path === "file") return handleSharedFile(request, env);
  await requireUser(request, env);
  if (path === "drive-token") return driveToken(request, env);
  // The id alone is no use without the secret, so Google Drive is offered only when both are there.
  return json({ dropbox: set(env.DROPBOX_APP_KEY), google: set(env.GOOGLE_CLIENT_SECRET) ? set(env.GOOGLE_CLIENT_ID) : null });
}
