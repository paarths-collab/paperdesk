// The person's own addresses on the server (worker/mail), and the one press that unsubscribes at a sender.
import { apiFetch } from "../workspace";

export interface Address { id: string; address: string; label: string; off: boolean; used: number }
export interface Box { available: boolean; addresses: Address[] }

export async function mailApi<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let r: Response;
  try { r = await apiFetch(path, { method, signal: AbortSignal.timeout(30_000), ...(body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) }); }
  catch { throw new Error("Couldn’t reach Paperdesk’s server. Check your connection and try again."); }
  const data = (await r.json().catch(() => null)) as { error?: string } | null;
  if (!r.ok || !data) throw new Error(data?.error ?? (r.status === 401 ? "Sign in again first." : "The server couldn’t do that. Try again."));
  return data as T;
}

/** No letter box (a server from before it, or none at all) is an answer, not a fault. */
export const addresses = async (): Promise<Box> => mailApi<Box>("/api/mail/addresses").catch(() => ({ available: false, addresses: [] }));
export const makeAddress = (label: string) => mailApi<{ address: Address }>("/api/mail/addresses", "POST", { label });
export const switchAddress = (id: string, off: boolean) => mailApi<{ address: Address }>("/api/mail/addresses", "POST", { id, off });
export const deleteAddress = (id: string) => mailApi<{ deleted: boolean }>(`/api/mail/addresses?id=${encodeURIComponent(id)}`, "DELETE");
export const unsubscribeAt = (url: string) => mailApi<{ sent: boolean }>("/api/mail/unsubscribe", "POST", { url });
