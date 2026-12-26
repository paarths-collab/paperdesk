// GET /api/lookup?word=…&lang=…&what=word|topic: a word in Wiktionary, or a name or subject in Wikipedia. For signed-in
// people only. It speaks to those two sites and nobody else, sends them the word and nothing about the person, keeps the
// answer in memory for a while and asks only so often. Their text is CC BY-SA, so every answer says where it is from.
import { requireUser } from "./auth";
import type { Env } from "./index";

export interface Sense { pos: string; meaning: string; example?: string }
export type Lookup =
  | { found: false }
  | { found: true; source: "wiktionary"; word: string; url: string; senses: Sense[]; /** What the word asked for is a form of this one, in the dictionary's words. */ form?: string }
  | { found: true; source: "wikipedia"; word: string; url: string; text: string };

const PER_MINUTE = 30;
const KEPT_MS = 60 * 60_000, KEPT_MOST = 500, TIMEOUT_MS = 6000, MOST_BYTES = 1_500_000;
const SENSES = 12, FORMS = 4;

const kept = new Map<string, { at: number; value: Lookup }>();
let asked: number[] = [];
/** For tests. */
export function resetLookup(): void { kept.clear(); asked = []; }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const refuse = (status: number, code: string, error: string) => json({ error, code }, status);

/** Wikimedia asks every program to say what it is, and how to reach whoever runs it. */
export function userAgent(env: Env): string {
  const contact = (env.LOOKUP_CONTACT ?? "").replace(/[^\x20-\x7e]|[()]/g, "").trim().slice(0, 200);
  return `Paperdesk/0.1 (reading app, word look-up${contact ? `; ${contact}` : ""})`;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…" };
export function plain(html: unknown, most = 400): string {
  if (typeof html !== "string") return "";
  const text = html.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, "").replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name: string) => {
      if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? all;
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    })
    .replace(/\s+/g, " ").trim();
  return text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text;
}

/** What an English word may be a form of, the likeliest first: "studies" → "study", "stopped" → "stop". */
export function baseForms(word: string): string[] {
  const w = word.toLowerCase().replace(/[’']s$/, ""), out = w === word.toLowerCase() ? [] : [w];
  const cut = (end: RegExp, ...to: string[]) => { if (end.test(w) && w.replace(end, "").length >= 2) out.push(...to.map((t) => w.replace(end, t))); };
  cut(/ies$/, "y"); cut(/ied$/, "y"); cut(/ier$/, "y"); cut(/iest$/, "y");
  cut(/([^aeiou])\1(ing|ed|er|est)$/, "$1");
  cut(/ing$/, "", "e"); cut(/ed$/, "", "e"); cut(/est$/, "", "e"); cut(/er$/, "", "e");
  cut(/es$/, "", "e"); cut(/s$/, ""); cut(/ly$/, "");
  return [...new Set(out)].filter((x) => x !== word && /^[a-z'’-]+$/.test(x)).slice(0, FORMS);
}

/** One of the two sites, and nowhere it might send us on to. Null when it has no such page. */
async function get(url: URL, env: Env): Promise<unknown> {
  let at = url;
  for (let hop = 0; hop < 3; hop++) {
    const agent = userAgent(env);
    const res = await fetch(at.href, { headers: { "user-agent": agent, "api-user-agent": agent, accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status >= 300 && res.status < 400) {
      const next = new URL(res.headers.get("location") ?? "", at);
      if (next.host !== url.host || next.protocol !== "https:") break;
      at = next;
      continue;
    }
    // 501: there are no definitions for that language.
    if (res.status === 404 || res.status === 501) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > MOST_BYTES) throw new Error("too big");
    return JSON.parse(text);
  }
  throw new Error("redirected elsewhere");
}

interface Usage { partOfSpeech?: unknown; definitions?: { definition?: unknown; examples?: unknown; parsedExamples?: { example?: unknown }[] }[] }
/** The senses of a page in the language of the text (the English Wiktionary keeps every language of a word on one page). */
export function sensesOf(page: unknown, lang: string): Sense[] {
  const p = page as Record<string, unknown> | null;
  const usages = (p?.[lang] ?? p?.usages ?? (lang === "en" ? undefined : p?.en)) as Usage[] | undefined;
  if (!Array.isArray(usages)) return [];
  return usages.flatMap((u) => (Array.isArray(u?.definitions) ? u.definitions : []).flatMap((d): Sense[] => {
    const meaning = plain(d?.definition);
    const example = plain(d?.parsedExamples?.[0]?.example ?? (Array.isArray(d?.examples) ? d.examples[0] : undefined), 240);
    return meaning ? [{ pos: plain(u.partOfSpeech, 40), meaning, ...(example && { example }) }] : [];
  }).slice(0, 4)).slice(0, SENSES);
}

/** “present participle and gerund of run” → "run": the entry says only what the word is a form of. */
const FORM = /^(?:(?:simple )?(?:past|plural|present|third-person|comparative|superlative|alternative|inflection|gerund)\b[^.:;]*?) of ([\p{L}\p{M}'’-]+)\b/iu;
function formOf(senses: Sense[]): { base: string; said: string } | null {
  const all = senses.map((s) => FORM.exec(s.meaning));
  return senses.length && all.every(Boolean) ? { base: all[0]![1], said: senses[0].meaning.replace(/[.:]$/, "") } : null;
}

async function define(word: string, lang: string, env: Env): Promise<Lookup> {
  const look = async (w: string) => sensesOf(await get(new URL(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(w.replace(/ /g, "_"))}`), env), lang);
  const answer = (w: string, senses: Sense[], form?: string): Lookup =>
    ({ found: true, source: "wiktionary", word: w, url: `https://en.wiktionary.org/wiki/${encodeURIComponent(w.replace(/ /g, "_"))}`, senses, ...(form && { form }) });
  // As asked, then in small letters, then with a capital (the app asks in small letters for a word that only begins a
  // sentence, and some words are only ever written with one).
  const capital = word.charAt(0).toLocaleUpperCase(lang) + word.slice(1);
  const tries = [...new Set([word, word.toLocaleLowerCase(lang), capital, ...(lang === "en" ? baseForms(word) : [])])];
  for (const w of tries) {
    const senses = await look(w);
    if (!senses.length) continue;
    const form = formOf(senses);
    const base = form ? await look(form.base) : [];
    return base.length ? answer(form!.base, base, `“${w}” is the ${form!.said}`) : answer(w, senses);
  }
  return { found: false };
}

async function topic(word: string, lang: string, env: Env): Promise<Lookup> {
  const page = await get(new URL(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(word.replace(/ /g, "_"))}`), env) as
    { type?: unknown; title?: unknown; extract?: unknown; content_urls?: { desktop?: { page?: unknown } } } | null;
  const text = plain(page?.extract, 600), url = page?.content_urls?.desktop?.page;
  // A page that only lists what a name can mean says nothing about this one.
  if (!page || page.type === "disambiguation" || !text || typeof url !== "string" || !url.startsWith(`https://${lang}.wikipedia.org/`)) return { found: false };
  return { found: true, source: "wikipedia", word: plain(page.title, 120) || word, url, text };
}

export async function handleLookup(request: Request, env: Env): Promise<Response> {
  await requireUser(request, env);
  const q = new URL(request.url).searchParams;
  const word = (q.get("word") ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  const lang = (q.get("lang") ?? "en").toLowerCase().split("-")[0], what = q.get("what") ?? "word";
  if (!word || word.length > 80 || word.split(" ").length > 6 || !/\p{L}/u.test(word) || /[\p{Cc}/\\?#<>[\]{}|]/u.test(word))
    return refuse(400, "bad-request", "Look up one word or a short name.");
  if (!/^[a-z]{2,3}$/.test(lang) || (what !== "word" && what !== "topic")) return refuse(400, "bad-request", "That look-up isn’t understood.");
  const key = `${what} ${lang} ${word}`, old = kept.get(key), now = Date.now();
  if (old && now - old.at < KEPT_MS) return json(old.value);
  asked = asked.filter((t) => now - t < 60_000);
  if (asked.length >= PER_MINUTE) return refuse(429, "limit", "That’s a lot of words at once. Try again in a minute.");
  asked.push(now);
  let value: Lookup;
  try { value = await (what === "topic" ? topic : define)(word, lang, env); }
  catch { return refuse(502, "network", "Wiktionary and Wikipedia didn’t answer. Try again in a moment."); }
  if (kept.size >= KEPT_MOST) kept.delete(kept.keys().next().value!);
  kept.set(key, { at: now, value });
  return json(value);
}
