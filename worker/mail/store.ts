// Addresses of the person's own: each is a door of the letter box (worker/inbox). Twenty random characters, no name.
import { randomInt } from "node:crypto";
import { changeDoor, doors, findDoor, openDoor, removeDoor, sha256, type Door } from "../inbox/store";

export const MAX_ADDRESSES = 50;
const LETTERS = "abcdefghijklmnopqrstuvwxyz0123456789";
export const newLocalPart = () => Array.from({ length: 20 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

export interface Address { id: string; address: string; label: string; off: boolean; used: number }
const shown = (d: Door, domain: string): Address => ({ id: d.id, address: `${d.data.local}@${domain}`, label: d.label, off: !!d.data.off, used: d.used });

export const listAddresses = async (connection: string, domain: string): Promise<Address[]> => (await doors(connection, "mail")).map((d) => shown(d, domain));

export async function makeAddress(connection: string, domain: string, label: string): Promise<Address | null> {
  if ((await doors(connection, "mail")).length >= MAX_ADDRESSES) return null;
  const local = newLocalPart();
  return shown(await openDoor(connection, { kind: "mail", lookup: sha256(local), label, data: { local, off: false } }), domain);
}
export async function switchAddress(connection: string, domain: string, id: string, off: boolean): Promise<Address | null> {
  const door = (await doors(connection, "mail")).find((d) => d.id === id);
  const next = door && (await changeDoor(connection, id, { data: { ...door.data, off } }));
  return next ? shown(next, domain) : null;
}
export async function deleteAddress(connection: string, id: string): Promise<boolean> {
  if (!(await doors(connection, "mail")).some((d) => d.id === id)) return false;
  await removeDoor(connection, id);
  return true;
}
/** The door for a recipient, or null when there is none or it is switched off. */
export async function doorFor(connection: string, domain: string, to: string): Promise<Door | null> {
  const [local, host, ...more] = to.trim().toLowerCase().split("@");
  if (more.length || host !== domain.toLowerCase()) return null;
  const door = await findDoor(connection, "mail", sha256(local.split("+")[0]));
  return door && !door.data.off ? door : null;
}
