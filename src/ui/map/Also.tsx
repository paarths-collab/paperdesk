// "Also in your library": two or three other items that share an idea with this one, each with the idea and the place
// it comes up. Worked out on the device from what is kept; nothing is shown when nothing is shared.
import { useEffect, useState } from "react";
import { mention, related, type Idea } from "../../lib/concepts";
import { readMap, updateIndex, type MapItem } from "../../lib/conceptStore";
import { useLive } from "../../lib/useLive";
import { hrefFor } from "../router";
import { besideName, openBeside, readingId } from "../../reader/beside/open";
import { passagesOf, type Passage } from "./passages";
import "./also.css";

interface Row { item: MapItem; idea: Idea; passage?: Passage }

async function find(docId: string): Promise<Row[]> {
  const { graph, items } = await readMap(), rows: Row[] = [];
  for (const r of related(graph, docId)) {
    const item = items.get(r.docId);
    if (item) rows.push({ item, idea: r.idea, passage: (await passagesOf(r.docId, r.idea, mention))[0] });
  }
  return rows;
}

export function Also({ docId }: { docId: string }) {
  const [ready, setReady] = useState(false);
  // The words of new and changed items are picked out when the browser has nothing better to do.
  useEffect(() => {
    let live = true;
    const go = () => void updateIndex().catch(() => {}).finally(() => { if (live) setReady(true); });
    const idle = typeof requestIdleCallback === "function";
    const id = idle ? requestIdleCallback(go, { timeout: 4000 }) : window.setTimeout(go, 800);
    return () => { live = false; if (idle) cancelIdleCallback(id); else clearTimeout(id); };
  }, [docId]);
  const rows = useLive(() => find(docId).catch(() => []), [docId, ready], [] as Row[]);
  if (!rows.length) return null;
  return (
    <section className="also" aria-label="Also in your library">
      <h2>Also in your library</h2>
      <ul>
        {rows.map(({ item, idea, passage }) => (
          <li key={item.id}>
            <a className="also-item" href={passage ? passage.href : hrefFor.item(item.id)}><b dir="auto">{item.title || "Untitled"}</b>{passage && <q dir="auto">{passage.text}</q>}</a>
            {readingId() === docId && <button type="button" className="also-beside" onClick={() => openBeside({ kind: "item", id: item.id })}>{besideName()}</button>}
            <a className="also-idea" href={hrefFor.map({ c: idea.key })}>Both on {idea.name}</a>
          </li>
        ))}
      </ul>
    </section>
  );
}
