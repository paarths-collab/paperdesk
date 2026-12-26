// Asking a catalogue, through the server. A password is kept on this device only (never synced, never in a
// backup) and is sent only to the scheme, host and port it was typed for.
import { AskError, askJson } from "../feeds/server";
import { fillSearch, openSearchTemplate, parseCatalogue, type Catalogue } from "./parse";

export interface Secret { user: string; password: string }

const originOf = (url: string) => { try { return new URL(url).origin; } catch { return ""; } };
const slot = (url: string) => `paperdesk:catalogue:${originOf(url)}`;

export function secretFor(url: string): Secret | null {
  try {
    const s = JSON.parse(localStorage.getItem(slot(url)) ?? "null") as Secret | null;
    return s && typeof s.user === "string" && typeof s.password === "string" ? s : null;
  } catch { return null; }
}
export function keepSecret(url: string, secret: Secret | null): void {
  try {
    if (secret) localStorage.setItem(slot(url), JSON.stringify(secret));
    else localStorage.removeItem(slot(url));
  } catch { /* private mode: asked again next time */ }
}

/** "Basic …" for this address, or undefined. An empty password is allowed. */
export function authFor(url: string): string | undefined {
  const s = secretFor(url);
  if (!s) return undefined;
  const bytes = new TextEncoder().encode(`${s.user}:${s.password}`);
  return "Basic " + btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
}

export class SignIn extends Error {
  constructor(public url: string, wrong: boolean) {
    super(wrong ? "That name and password weren’t accepted." : "This catalogue asks you to sign in.");
    this.name = "SignIn";
  }
}

interface Answer { status: number; url: string; type: string; text: string }

async function fetchText(url: string, signal?: AbortSignal): Promise<Answer> {
  const auth = authFor(url);
  const answer = await askJson<Answer>(`/api/catalogue?${new URLSearchParams({ url })}`, { signal, headers: auth ? { "x-catalogue-auth": auth } : {} });
  if (answer.status === 401 || answer.status === 403) throw new SignIn(url, !!auth);
  if (answer.status !== 200) throw new AskError("network", `Their server answered with error ${answer.status}. Try again later.`);
  return answer;
}

export async function loadCatalogue(url: string, signal?: AbortSignal): Promise<Catalogue> {
  const answer = await fetchText(url, signal);
  return parseCatalogue(answer.text, answer.url);
}

/** The address that searches a catalogue for these words, asking for its search description when it has one. */
export async function searchAddress(search: NonNullable<Catalogue["search"]>, words: string, extra?: Record<string, string>, signal?: AbortSignal): Promise<string> {
  let template = search.href;
  if (search.kind === "file") {
    const answer = await fetchText(search.href, signal);
    template = openSearchTemplate(answer.text, answer.url);
    if (!template) throw new AskError("network", "This catalogue’s search doesn’t work.");
  }
  return fillSearch(template, words, extra);
}
