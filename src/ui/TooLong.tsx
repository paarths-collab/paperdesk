// An item over sync's size limit stays on this device. It is said once in Settings and on the item's own page.
import { db } from "../lib/db";
import { waitingTooLong } from "../lib/syncEngine";
import { useLive } from "./deps";
import { hrefFor } from "./router";

async function named(id?: string) {
  const d = db(), rows = (await waitingTooLong(d)).filter((e) => !id || e.key === `docs:${id}`);
  return Promise.all(rows.map(async (e) => {
    const row = await d.table(e.table).get(e.id) as { title?: string; deleted?: boolean } | undefined;
    return { key: e.key, title: row?.title || "Untitled", href: e.table === "docs" && !row?.deleted ? hrefFor.item(e.id) : "" };
  }));
}

/** With an `id`, the line for that item's page; without, one line naming everything that waits. */
export function TooLong({ id }: { id?: string }) {
  const rows = useLive(() => named(id).catch(() => []), [id], [] as Awaited<ReturnType<typeof named>>);
  if (!rows.length) return null;
  if (id) return <p className="muted">Too long to sync, so it stays on this device.</p>;
  return <p className="status" role="status">Too long to sync, so it stays on this device: {rows.map((r, i) => <span key={r.key}>{i > 0 && ", "}{r.href ? <a href={r.href}>{r.title}</a> : r.title}</span>)}</p>;
}
