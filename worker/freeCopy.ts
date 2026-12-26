import { configuredPlan, recordSpend } from "./aiAccount";
import { buildOpenAiBody, cleanCountry, readJson, requireKey, safetyId, streamOpenAi, whoIs, type AiEnv, type AiSourceOut } from "./ai";
import { serviceName, usesOther } from "./aiService";
import { AiHttpError } from "./aiErrors";
import { fetchPage } from "./fetchPage";
import { planFor } from "./models";
import { takeUsage } from "./usage";
import { checkUrl } from "./urlCheck";

/*
 * POST /api/free-copy { url?, title, doi?, country?, allowAi? } — when saving an article fails
 * (PLAN.md section 4, "Web search when saving fails"). Free steps first:
 *   1. a DOI goes to Unpaywall (only when UNPAYWALL_EMAIL is set; Unpaywall asks callers for a contact
 *      email, so use a project address, never anyone's personal email);
 *   2. the link goes to the Wayback Machine's availability API, and the snapshot is fetched with the
 *      same safety rules as /api/fetch (fetchPage: public addresses only, robots.txt, size, timeout);
 *   3. otherwise a labelled AI web-search summary (Luna, up to 3 searches, one web action), streamed
 *      like /api/ai with "kind":"web-summary" and the title in the final event.
 * Steps 1–2 answer JSON { kind: "unpaywall" | "wayback", title, url, html?, sources }.
 */

const LOOKUP_TIMEOUT_MS = 8000;

export interface FreeCopyInput {
  url: string;
  title: string;
  doi: string;
  country: string;
  allowAi: boolean;
}

export interface FreeCopyFound {
  kind: "unpaywall" | "wayback";
  title: string;
  url: string;
  html?: string;
  sources: AiSourceOut[];
}

/** A DOI ("10.xxxx/…") from a DOI field, a doi.org link or any link that contains one. */
export function findDoi(...values: string[]): string {
  for (const v of values) {
    if (!v) continue;
    let s = v;
    try {
      s = decodeURIComponent(v);
    } catch {
      /* keep it as it is */
    }
    const m = /\b(10\.\d{4,9}\/[^\s"'<>#?]+)/i.exec(s);
    if (!m) continue;
    const doi = m[1].replace(/[.,;:)\]}]+$/, "");
    // ".." or "//" would climb out of the Unpaywall path once the DOI is put in a URL.
    if (doi.includes("..") || doi.includes("//")) continue;
    return doi;
  }
  return "";
}

export function parseFreeCopyInput(body: Record<string, unknown>): FreeCopyInput {
  const s = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\u0000/g, "").trim().slice(0, max) : "");
  let url = s(body.url, 2048);
  if (url) {
    try {
      const u = new URL(url);
      if (u.protocol !== "http:" && u.protocol !== "https:") url = "";
    } catch {
      url = "";
    }
  }
  const title = s(body.title, 500);
  if (!url && !title) throw new AiHttpError("bad-request", "Add the article's link or title.");
  return { url, title, doi: findDoi(s(body.doi, 300), url), country: cleanCountry(body.country), allowAi: body.allowAi !== false };
}

async function getJson(url: string): Promise<unknown> {
  try {
    const res = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      return null;
    }
    return await res.json();
  } catch {
    return null;
  }
}

/** The page's HTML through fetchPage's safety rules, or undefined if it can't be fetched (PDF, blocked…). */
async function tryHtml(url: string, env: AiEnv): Promise<string | undefined> {
  try {
    const obeyRobots = (env.ROBOTS_MODE ?? "").trim().toLowerCase() !== "ignore";
    return (await fetchPage(url, { obeyRobots })).html;
  } catch {
    return undefined;
  }
}

const isWebUrl = (s: unknown): s is string => {
  if (typeof s !== "string") return false;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
};

export async function tryUnpaywall(input: FreeCopyInput, env: AiEnv): Promise<FreeCopyFound | null> {
  const email = env.UNPAYWALL_EMAIL?.trim();
  if (!email || !input.doi) return null;
  const path = input.doi.split("/").map(encodeURIComponent).join("/");
  const j = (await getJson(`https://api.unpaywall.org/v2/${path}?email=${encodeURIComponent(email)}`)) as {
    is_oa?: unknown;
    title?: unknown;
    best_oa_location?: { url?: unknown; url_for_landing_page?: unknown; url_for_pdf?: unknown; host_type?: unknown } | null;
  } | null;
  const loc = j?.best_oa_location;
  if (!j || j.is_oa !== true || !loc) return null;
  const landing = isWebUrl(loc.url_for_landing_page) ? loc.url_for_landing_page : isWebUrl(loc.url) ? loc.url : "";
  const pdf = isWebUrl(loc.url_for_pdf) ? loc.url_for_pdf : "";
  const url = landing || pdf;
  if (!url) return null;
  const title = (typeof j.title === "string" && j.title.trim()) || input.title || "Free copy";
  const where = loc.host_type === "repository" ? "an open repository" : "the publisher";
  const html = landing ? await tryHtml(landing, env) : undefined;
  const sources: AiSourceOut[] = [{ title: `Free copy from ${where} (found by Unpaywall)`, url }];
  if (pdf && pdf !== url) sources.push({ title: "PDF of the free copy", url: pdf });
  return { kind: "unpaywall", title, url, ...(html ? { html } : {}), sources };
}

export async function tryWayback(input: FreeCopyInput, env: AiEnv): Promise<FreeCopyFound | null> {
  if (!input.url) return null;
  try {
    checkUrl(input.url, false); // only public web addresses are looked up
  } catch {
    return null;
  }
  const j = (await getJson(`https://archive.org/wayback/available?url=${encodeURIComponent(input.url)}`)) as {
    archived_snapshots?: { closest?: { available?: unknown; url?: unknown; timestamp?: unknown; status?: unknown } };
  } | null;
  const snap = j?.archived_snapshots?.closest;
  if (!snap || snap.available !== true || typeof snap.timestamp !== "string" || !/^\d{4,14}$/.test(snap.timestamp)) return null;
  if (snap.status !== undefined && String(snap.status) !== "200") return null;
  // "id_" asks for the page as it was saved, without the archive's toolbar.
  const raw = `https://web.archive.org/web/${snap.timestamp}id_/${input.url}`;
  const html = await tryHtml(raw, env);
  if (!html) return null;
  const view = isWebUrl(snap.url) ? snap.url.replace(/^http:/, "https:") : `https://web.archive.org/web/${snap.timestamp}/${input.url}`;
  const ts = snap.timestamp;
  const date = ts.length >= 8 ? `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}` : ts.slice(0, 4);
  return {
    kind: "wayback",
    title: input.title || input.url,
    url: view,
    html,
    sources: [{ title: `Internet Archive copy saved ${date}`, url: view }],
  };
}

export function freeCopyPrompt(input: FreeCopyInput): string {
  const lines = ["Find a legal free copy of this piece, then write a short labelled summary of it."];
  if (input.title) lines.push(`Title: ${input.title}`);
  if (input.url) lines.push(`Link: ${input.url}`);
  if (input.doi) lines.push(`DOI: ${input.doi}`);
  return lines.join("\n");
}

export async function handleFreeCopy(request: Request, env: AiEnv): Promise<Response> {
  const who = await whoIs(request, env);
  const input = parseFreeCopyInput(await readJson(request));

  const found = (await tryUnpaywall(input, env)) ?? (await tryWayback(input, env));
  if (found) return new Response(JSON.stringify(found), { headers: { "content-type": "application/json", "cache-control": "no-store" } });

  if (!input.allowAi) {
    throw new AiHttpError(
      "off",
      "No free copy was found. AI is off, so there's no AI summary either. Use Capture from my browser or Paste to save the article.",
      404,
    );
  }
  if (usesOther(env)) {
    throw new AiHttpError("off", `No free copy was found. ${serviceName(env)} can’t search the web, so there’s no AI summary either. Use Capture from my browser or Paste to save the article.`, 404);
  }
  const key = requireKey(env);
  const plan = await configuredPlan(env, planFor("free-copy", "quick", "auto", true));
  await takeUsage(env, who, plan.usage, plan.dailyLimit);
  const body = buildOpenAiBody(
    plan,
    { task: "free-copy", prompt: freeCopyPrompt(input), context: [], history: [], model: "quick", effort: "auto", web: true, country: input.country },
    await safetyId(who.id),
  );
  return streamOpenAi(key, body, plan, { kind: "web-summary", title: input.title || input.url }, request.signal, response => recordSpend(env, plan.model.id, response));
}
