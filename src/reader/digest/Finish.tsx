// When an item is finished, read to its end or marked so, one card waits below the last words. It waits there until it
// is answered or closed, and doesn’t come again after that.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cardShows, cardWaits, FINISHED, TAKEAWAY, type Finished } from "../../lib/digest";
import { listDocs } from "../../lib/repo";
import { getKept, keep, listCards, listSessions, listTasks } from "../../lib/study";
import type { Doc } from "../../lib/types";
import { FinishCard } from "../../ui/item/FinishCard";
import { nextToRead, numbersOf, type Numbers } from "../../ui/item/numbers";
import { useReader } from "../reader";

const note = (docId: string, data: Finished) => void keep(docId, FINISHED, "", data).catch(() => {});

/** So much has to have been read or heard of it before reaching the end counts: skimming down to look isn't finishing. */
const WORDS = 150, SHARE = 0.4;

export function Finish() {
  const r = useReader(), { api, doc, attention } = r;
  const [card, setCard] = useState<{ numbers: Numbers; next?: Doc; marked: boolean; draft: string } | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null), latest = useRef(r), asked = useRef(false), takenBack = useRef(false);
  const wasDone = useRef(doc.done), wasRead = useRef(doc.done || doc.progress > 0.97);
  latest.current = r;

  useEffect(() => {
    if (!api) return;
    const el = document.createElement("div");
    api.root.after(el);
    setHost(el);
    return () => { el.remove(); setHost(null); };
  }, [api]);

  const finish = useCallback(async (marked: boolean) => {
    // Marked as not finished in this visit: only marking it finished brings the card back, not reading at its end.
    // (A page with no words was never finished by reading it.)
    if (asked.current || (!marked && (takenBack.current || !latest.current.api?.totalWords))) return;
    asked.current = true;
    const { doc, api } = latest.current;
    const row = await getKept<Finished>(doc.id, FINISHED);
    if (row && !cardWaits(row)) return;
    const [cards, tasks, sessions, docs] = await Promise.all([listCards(doc.id), listTasks(doc.id), listSessions(), listDocs()]);
    // Taken back while this was being put together.
    if (!asked.current) return;
    if (!cardShows(row)) await keep(doc.id, FINISHED, "", { said: row?.data.said ?? "" });
    setCard({ marked, draft: row?.data.said ?? "", numbers: numbersOf(api?.highlights.length ?? 0, cards, tasks, sessions.filter((s) => s.docId === doc.id)), next: nextToRead(docs, doc) });
  }, []);
  // (A card that can't be put together is simply not shown.)
  const show = useCallback((marked: boolean) => { void finish(marked).catch(() => {}); }, [finish]);

  useEffect(() => {
    if (doc.done === wasDone.current) return;
    wasDone.current = doc.done;
    takenBack.current = !doc.done;
    if (doc.done) { show(true); return; }
    asked.current = false;
    setCard(null);
    void getKept<Finished>(doc.id, FINISHED).then((row) => { if (cardShows(row) && takenBack.current) note(doc.id, { ...row!.data, back: true }); }, () => {});
  }, [doc.done, doc.id, show]);
  // One that was neither answered nor closed is still there the next time, wherever in the text that is.
  useEffect(() => {
    if (api) void getKept(latest.current.doc.id, FINISHED).then((row) => {
      if (cardShows(row)) show(false);
      else if (cardWaits(row)) wasRead.current = false; // taken back: reading to its end finishes it again
    }, () => {});
  }, [api, show]);
  useEffect(() => {
    if (!api || !attention) return;
    return attention.on(() => {
      if (!wasRead.current && api.progress >= 0.995 && attention.read.words + attention.heard.words >= Math.min(WORDS, api.totalWords * SHARE)) show(false);
    });
  }, [api, attention, show]);

  // Marked as finished from a menu, further up the page: say where the card is.
  useEffect(() => {
    if (!card?.marked || !host || host.getBoundingClientRect().top < window.innerHeight) return;
    latest.current.offer({ id: "finished", icon: "check", text: "You finished it.", priority: 1, seconds: 20, actions: [{ label: "See what you took from it", run: () => host.scrollIntoView({ block: "center" }) }] });
    return () => latest.current.withdraw("finished");
  }, [card, host]);

  if (!card || !host) return null;
  const settled = () => note(doc.id, { at: Date.now() });
  return createPortal(
    <FinishCard
      docId={doc.id} numbers={card.numbers} goal={doc.goal ?? ""} next={card.next} onClose={() => { settled(); setCard(null); }}
      draft={card.draft} onDraft={(said) => note(doc.id, { said })}
      onKeep={(said) => r.panel.clip(`**${TAKEAWAY}**\n\n${said.replace(/([\\`*_[\]<~#])/g, "\\$1")}`).then(settled)}
    />, host);
}
