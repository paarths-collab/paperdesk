// Asking a catalogue, through the server. A password is kept on this device only (never synced, never in a
// backup) and is sent only to the scheme, host and port it was typed for.
import { AskError, askJson } from "../feeds/server";
import { fillSearch, openSearchTemplate, parseCatalogue, type Catalogue } from "./parse";

export interface Secret { user: string; password: string }

export const originOf = (url: string): string => { try { return new URL(url).origin; } catch { return ""; } };
export const sameOrigin = (a: string, b: string): boolean => !!originOf(a) && originOf(a) === originOf(b);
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

/** The password for this address, but only when the catalogue that names it (`from`) is at the same origin: what one
 *  catalogue says must not send a password to another server. */
export const authFrom = (url: string, from: string): string | undefined => (sameOrigin(url, from) ? authFor(url) : undefined);

async function fetchText(url: string, from: string, signal?: AbortSignal): Promise<Answer> {
  const auth = authFrom(url, from);
  const answer = await askJson<Answer>(`/api/catalogue?${new URLSearchParams({ url })}`, { signal, headers: auth ? { "x-catalogue-auth": auth } : {} });
  if (answer.status === 401 || answer.status === 403) throw new SignIn(url, !!auth);
  if (answer.status !== 200) throw new AskError("network", `Their server answered with error ${answer.status}. Try again later.`);
  return answer;
}

/** `from` is the catalogue that named this address; left out for one the person chose. */
export async function loadCatalogue(url: string, signal?: AbortSignal, from = url): Promise<Catalogue> {
  const answer = await fetchText(url, from, signal);
  const found = parseCatalogue(answer.text, answer.url);
  for (const entry of found.entries) entry.at = answer.url;
  // The next page is asked for by itself while scrolling: only at the catalogue's own address.
  if (!sameOrigin(found.next, answer.url)) found.next = "";
  return found;
}

/** The address that searches a catalogue for these words, asking for its search description when it has one. */
export async function searchAddress(search: NonNullable<Catalogue["search"]>, words: string, from: string, extra?: Record<string, string>, signal?: AbortSignal): Promise<string> {
  let template = search.href;
  if (search.kind === "file") {
    const answer = await fetchText(search.href, from, signal);
    template = openSearchTemplate(answer.text, answer.url);
    if (!template) throw new AskError("network", "This catalogue’s search doesn’t work.");
  }
  return fillSearch(template, words, extra);
}
