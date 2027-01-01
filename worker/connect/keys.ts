// Secrets of "other apps": personal keys (only their SHA-256 is kept) and, for tokens the server has to use again,
// sealing with a key that lives in the environment (READER_SECRETS_KEY), not in the database.
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { doors, findDoor, openDoor, removeDoor, sha256, type Door } from "../inbox/store";

export const MAX_KEYS = 5;
export const random = (bytes = 24) => randomBytes(bytes).toString("base64url");
export const sameText = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

export async function makeKey(connection: string, label: string): Promise<{ key: string; door: Door } | null> {
  if ((await doors(connection, "key")).length >= MAX_KEYS) return null;
  const key = "pd_" + random(32), hash = sha256(key);
  return { key, door: await openDoor(connection, { kind: "key", lookup: hash, label, data: { hash } }) };
}
export async function keyDoor(connection: string, key: string): Promise<Door | null> {
  if (!/^pd_[\w-]{20,80}$/.test(key)) return null;
  const hash = sha256(key), door = await findDoor(connection, "key", hash);
  return door && sameText(String(door.data.hash), hash) ? door : null;
}
export async function withdraw(connection: string, id: string): Promise<boolean> {
  if (!(await doors(connection, "key")).some((d) => d.id === id)) return false;
  await removeDoor(connection, id);
  return true;
}

/** The owner's READER_SECRETS_KEY, when it is long enough to be worth sealing with. */
export const secretsKeyOf = (value: string | undefined): string | undefined => { const key = value?.trim() ?? ""; return key.length >= 32 ? key : undefined; };

const aes = (secret: string) => createHash("sha256").update("paperdesk-secrets:" + secret).digest();
export function seal(text: string, secret: string): string {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", aes(secret), iv);
  const sealed = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString("base64");
}
export function unseal(sealed: string, secret: string): string {
  const all = Buffer.from(sealed, "base64"), decipher = createDecipheriv("aes-256-gcm", aes(secret), all.subarray(0, 12));
  decipher.setAuthTag(all.subarray(12, 28));
  return Buffer.concat([decipher.update(all.subarray(28)), decipher.final()]).toString("utf8");
}
