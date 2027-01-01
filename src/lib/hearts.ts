// The hearts on Home: what a person marked as a favourite. Each is a row of the table `kept`, so it is in backups and on
// their other devices. A post is named by the same key on every device: "doc:<id>", "note:<id>" or "edition:<name>".
import { db } from "./db";
import { keep, keptId, listKept, removeKept } from "./study";

const KIND = "heart";
export const listHearts = async (): Promise<string[]> => (await listKept("", KIND)).map((k) => k.key);
export async function setHeart(key: string, on: boolean): Promise<void> {
  if (on) await keep("", KIND, key, true);
  else await removeKept(keptId("", KIND, key));
}

/** Where hearts were kept before: in this browser only. */
const OLD = "reader:home-likes";
function oldHearts(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(OLD) || "[]");
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === "string" && !!k) : [];
  } catch { return []; }
}
/** Takes the old list over, once: it is removed only after every heart is saved, and one taken back on another
 *  device since stays taken back. */
export async function takeOverHearts(): Promise<void> {
  const old = oldHearts();
  if (!old.length) return;
  for (const key of old) if (!(await db().kept.get(keptId("", KIND, key)))) await keep("", KIND, key, true);
  try { localStorage.removeItem(OLD); } catch { /* blocked: looked at again next time, which changes nothing */ }
}
