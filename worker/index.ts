import { handleSync } from "./librarySync";
import { overview } from "./aiAccount";
import { handleAi, handleAiUsage, readJson } from "./ai";
import { handleHermes } from "./hermes";
import { AiHttpError } from "./aiErrors";
import { browserSession, checkAuthConfig, requireUser } from "./auth";
import { FetchError, type ServerErrorCode } from "./errors";
import { fetchPage } from "./fetchPage";
import { handleFreeCopy } from "./freeCopy";
import { handleImport } from "./driveToken";
import { handleInbox } from "./inbox";
import { handleMail, handleMailIn } from "./mail/inbound";
import { handleConnect } from "./connect";
import { handleBotIn } from "./connect/adapters";
import { handleFeed as handleOutFeed } from "./connect/feed";
import { handleIn } from "./connect/incoming";
import { handlePicture } from "./picture";
import { handleFeed } from "./feed";
import { handleCatalogue, handleCatalogueFile } from "./catalogue";
import { handleTranscription } from "./transcribe";
import { handleLookup } from "./lookup";
import { handleSpeech } from "./speech";

export const VERSION = "0.1.0";

/** Minimal local types for the Worker runtime (no @cloudflare/workers-types). */
export interface Env {
  LOCAL_ONLY?: string;
  READER_USAGE_FILE?: string;
  NEON_DATABASE_URL?: string;
  READER_SYNC_ORIGIN?: string;
  READER_ACCESS_KEY?: string;
  REQUIRE_AUTH?: string;
  /** "obey" (default) or "ignore". */
  ROBOTS_MODE?: string;
  /** AI (step 2): the OpenAI key as a Worker secret; without it every AI call answers "not-set-up". */
  OPENAI_API_KEY?: string;
  OPENAI_TRANSCRIPTION_MODEL?: string;
  VOICE_LIMIT?: string;
  /** A project contact address for Unpaywall (never a personal email). Unset = skip Unpaywall. */
  UNPAYWALL_EMAIL?: string;
  /** Daily limits per person, "quick,deeper,web" (default "80,5,4"). */
  AI_LIMITS?: string;
  /** Another service than OpenAI, set by the owner of the server only (empty = OpenAI). */
  AI_BASE_URL?: string;
  AI_API_KEY?: string;
  AI_MODEL_QUICK?: string;
  AI_MODEL_DEEPER?: string;
  AI_NAME?: string;
  AI_FORM?: string;
  AI_CONTEXT_CHARS?: string;
  AI_VOICE_URL?: string;
  AI_VOICE_MODEL?: string;
  /** Optional, isolated Hermes reading coach. Separate from the general AI provider. */
  HERMES_BASE_URL?: string;
  HERMES_API_KEY?: string;
  HERMES_MODEL?: string;
  /** Choosing files from Dropbox and Google Drive (DEPLOYMENT.md). Unset = those buttons stay away. */
  DROPBOX_APP_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** How Wikimedia can reach the owner of this server about word look-ups. */
  LOOKUP_CONTACT?: string;
  /** The speech model for the paid voice (unset = none) and its requests a day per person. */
  SPEECH_MODEL?: string;
  SPEECH_LIMIT?: string;
  /** Newsletters by email (worker/mail): the domain addresses are on, the service, its shared secret and, for Resend, its API key. */
  MAIL_DOMAIN?: string;
  MAIL_PROVIDER?: string;
  MAIL_INBOUND_SECRET?: string;
  MAIL_API_KEY?: string;
  /** Seals the tokens of other services (worker/connect). */
  READER_SECRETS_KEY?: string;
  /** How the sources of books and feeds can reach the owner of this server. */
  READER_CONTACT?: string;
  /** Home book servers with private addresses that may be called (see DEPLOYMENT.md). */
  CATALOGUE_PRIVATE_HOSTS?: string;
  ASSETS?: { fetch(request: Request): Promise<Response> };
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...extra },
  });
}

function errorJson(code: ServerErrorCode, error: string, status: number, extra?: Record<string, string>): Response {
  return json({ error, code }, status, extra);
}

const methodNotAllowed = (allow: string) =>
  errorJson("bad-url", "That method isn't supported here.", 405, { allow });

async function handleFetch(request: Request, env: Env): Promise<Response> {
  await requireUser(request, env);
  const target = new URL(request.url).searchParams.get("url")?.trim() ?? "";
  if (!target) throw new FetchError("bad-url", "Add a link to fetch.");
  const obeyRobots = (env.ROBOTS_MODE ?? "").trim().toLowerCase() !== "ignore";
  const page = await fetchPage(target, { obeyRobots });
  return json(page);
}

export async function handleRequest(request: Request, env: Env = {}): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname !== "/api" && !pathname.startsWith("/api/")) {
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return errorJson("bad-url", "Not found.", 404);
  }
  try {
    checkAuthConfig(env);
    if (pathname === "/api/health") {
      if (request.method !== "GET" && request.method !== "HEAD") return methodNotAllowed("GET, HEAD");
      return json({ ok: true, version: VERSION });
    }
    if (pathname === "/api/session" || pathname === "/api/logout") {
      const logout = pathname === "/api/logout";
      if (request.method !== "POST" && (logout || request.method !== "GET")) return methodNotAllowed(logout ? "POST" : "GET, POST");
      const { expires, cookie } = await browserSession(request, env, logout ? "logout" : request.method === "GET" ? "check" : "login");
      return json({ expires }, 200, cookie ? { "set-cookie": cookie } : {});
    }
    if (pathname === "/api/access") {
      if (request.method !== "GET") return methodNotAllowed("GET");
      await requireUser(request, env);
      return json({ available: true, mode: env.LOCAL_ONLY === "true" ? "local" : "private" });
    }
    if (pathname === "/api/sync") {
      if (request.method !== "POST") return methodNotAllowed("POST");
      return await handleSync(request, env);
    }
    if (pathname === "/api/inbox" || pathname.startsWith("/api/inbox/")) return await handleInbox(request, env);
    // These take from outside and prove themselves their own way (a signature, a key, a secret address).
    if (pathname === "/api/mail/in") return await handleMailIn(request, env);
    if (pathname === "/api/in") return await handleIn(request, env);
    if (pathname.startsWith("/api/in/")) return await handleBotIn(request, env);
    if (pathname.startsWith("/api/out/")) return await handleOutFeed(request, env);
    if (pathname.startsWith("/api/mail/")) return await handleMail(request, env);
    if (pathname === "/api/connect" || pathname.startsWith("/api/connect/")) return await handleConnect(request, env);
    if (pathname.startsWith("/api/import/")) return await handleImport(request, env);
    if (pathname === "/api/library") {
      if (request.method !== "GET" && request.method !== "POST") return methodNotAllowed("GET, POST");
      return json({ available: false, localOnly: true, error: "This legacy endpoint has been retired. Use Settings to configure sync." }, 410);
    }
    if (pathname === "/api/transcribe") {
      if (request.method !== "POST") return methodNotAllowed("POST");
      return await handleTranscription(request, env);
    }
    if (pathname === "/api/fetch") {
      if (request.method !== "GET") return methodNotAllowed("GET");
      return await handleFetch(request, env);
    }
    if (pathname === "/api/picture") {
      if (request.method !== "GET") return methodNotAllowed("GET");
      return await handlePicture(request, env);
    }
    if (pathname === "/api/feed" || pathname === "/api/catalogue" || pathname === "/api/catalogue/file") {
      if (request.method !== "GET") return methodNotAllowed("GET");
      return await (pathname === "/api/feed" ? handleFeed : pathname === "/api/catalogue" ? handleCatalogue : handleCatalogueFile)(request, env);
    }
    if (pathname === "/api/lookup") {
      if (request.method !== "GET") return methodNotAllowed("GET");
      return await handleLookup(request, env);
    }
    if (pathname === "/api/speech") {
      if (request.method !== "POST") return methodNotAllowed("POST");
      return await handleSpeech(request, env);
    }
    if (pathname === "/api/hermes") {
      if (request.method !== "GET" && request.method !== "POST") return methodNotAllowed("GET, POST");
      return json(await handleHermes(request, env));
    }
    if (pathname === "/api/ai") {
      if (request.method !== "POST") return methodNotAllowed("POST");
      return await handleAi(request, env);
    }
    if (pathname === "/api/ai/settings") {
      await requireUser(request, env);
      if (request.method === "GET") return json(await overview(env));
      if (request.method !== "POST") return methodNotAllowed("GET, POST");
      if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
        throw new AiHttpError("bad-request", "Send AI preferences as JSON.");
      const prefs = await readJson(request);
      return json(await overview(env, prefs));
    }
    if (pathname === "/api/ai/usage") {
      if (request.method !== "GET") return methodNotAllowed("GET");
      return await handleAiUsage(request, env);
    }
    if (pathname === "/api/free-copy") {
      if (request.method !== "POST") return methodNotAllowed("POST");
      return await handleFreeCopy(request, env);
    }
    return errorJson("bad-url", "There's no such API route.", 404);
  } catch (e) {
    if (e instanceof AiHttpError) return json({ error: e.message, code: e.code }, e.status);
    if (e instanceof FetchError) return errorJson(e.code, e.message, e.status);
    console.error("api error", e);
    if (pathname.startsWith("/api/ai") || pathname === "/api/hermes" || pathname === "/api/free-copy" || pathname === "/api/transcribe" || pathname === "/api/speech") {
      return json({ error: "The AI request failed because of a problem on the server. Try again.", code: "server" }, 502);
    }
    return errorJson("network", "Couldn't fetch that page because of a problem on the server.", 502);
  }
}

export default {
  async fetch(request: Request, env: Env, _ctx?: ExecutionContext): Promise<Response> {
    return handleRequest(request, env ?? {});
  },
};
