// Shared Node API entry for local use and the Railway backend.
import { handleRequest, type Env } from "../worker/index";

/** Lets the Node servers wait for an in-progress usage write before they exit. */
export { drainUsage } from "../worker/localUsage";

export { initializeDatabase, closeDatabases } from "../worker/postgres";
export { databaseStartupError } from "./databaseStartup";

const ENV_KEYS = ["LOCAL_ONLY", "READER_SYNC_ORIGIN", "READER_USAGE_FILE", "READER_ACCESS_KEY", "ROBOTS_MODE", "OPENAI_API_KEY", "OPENAI_TRANSCRIPTION_MODEL", "VOICE_LIMIT", "UNPAYWALL_EMAIL", "AI_LIMITS",
  "AI_BASE_URL", "AI_API_KEY", "AI_MODEL_QUICK", "AI_MODEL_DEEPER", "AI_NAME", "AI_FORM", "AI_CONTEXT_CHARS", "AI_VOICE_URL", "AI_VOICE_MODEL", "LOOKUP_CONTACT", "SPEECH_MODEL", "SPEECH_LIMIT",
  "HERMES_BASE_URL", "HERMES_API_KEY", "HERMES_MODEL",
  "MAIL_DOMAIN", "MAIL_PROVIDER", "MAIL_INBOUND_SECRET", "MAIL_API_KEY", "READER_SECRETS_KEY", "READER_CONTACT", "CATALOGUE_PRIVATE_HOSTS",
  "DROPBOX_APP_KEY", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"] as const;

/** Server-only settings; secrets are never included in the frontend build. */
export function envFrom(source: Record<string, string | undefined>): Env {
  const env: Env = {};
  for (const k of ENV_KEYS) if (source[k]) env[k] = source[k];
  if (source.LOCAL_ONLY !== "true" && source.NEON_DATABASE_URL) env.NEON_DATABASE_URL = source.NEON_DATABASE_URL;
  if (source.VERCEL === "1" || source.NODE_ENV === "production") env.REQUIRE_AUTH = "true";
  return env;
}

/** Puts the original /api/<path> back into the URL after Vercel's rewrite. */
export function originalRequest(request: Request): Request {
  const url = new URL(request.url);
  const path = url.searchParams.get("__path");
  if (path === null) return request;
  url.searchParams.delete("__path");
  url.pathname = "/api/" + path.replace(/^\/+/, "");
  const init: RequestInit & { duplex?: string } = { method: request.method, headers: request.headers, signal: request.signal };
  if (request.method !== "GET" && request.method !== "HEAD") { init.body = request.body; init.duplex = "half"; }
  return new Request(url, init);
}

const processEnv = () => ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {});

async function handle(request: Request): Promise<Response> {
  return handleRequest(originalRequest(request), envFrom(processEnv()));
}

export const GET = handle;
export const HEAD = handle;
export const POST = handle;
export const OPTIONS = handle;
