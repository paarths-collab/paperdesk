// When an item is finished, read to its end or marked so, one card waits below the last words. It is shown once.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FINISHED, TAKEAWAY } from "../../lib/digest";
import { listDocs } from "../../lib/repo";
import { getKept, keep, listCards, listSessions, listTasks } from "../../lib/study";
import type { Doc } from "../../lib/types";
import { FinishCard } from "../../ui/item/FinishCard";
import { nextToRead, numbersOf, type Numbers } from "../../ui/item/numbers";
import { useReader } from "../reader";

/** So much has to have been read or heard of it before reaching the end counts: skimming down to look isn't finishing. */
const WORDS = 150, SHARE = 0.4;

export function Finish() {
  const r = useReader(), { api, doc, attention } = r;
  const [card, setCard] = useState<{ numbers: Numbers; next?: Doc; marked: boolean } | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null), latest = useRef(r), asked = useRef(false);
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
    if (asked.current) return;
    asked.current = true;
    const { doc, api } = latest.current;
    if (await getKept(doc.id, FINISHED)) return;
    const [cards, tasks, sessions, docs] = await Promise.all([listCards(doc.id), listTasks(doc.id), listSessions(), listDocs()]);
    await keep(doc.id, FINISHED, "", { at: Date.now() });
    setCard({ marked, numbers: numbersOf(api?.highlights.length ?? 0, cards, tasks, sessions.filter((s) => s.docId === doc.id)), next: nextToRead(docs, doc) });
  }, []);
  // (A card that can't be put together is simply not shown.)
  const show = useCallback((marked: boolean) => { void finish(marked).catch(() => {}); }, [finish]);

  useEffect(() => {
    if (doc.done === wasDone.current) return;
    wasDone.current = doc.done;
    if (doc.done) show(true); else setCard(null);
  }, [doc.done, show]);
  useEffect(() => {
    if (!api || !attention || wasRead.current) return;
    return attention.on(() => {
      if (api.progress >= 0.995 && attention.read.words + attention.heard.words >= Math.min(WORDS, api.totalWords * SHARE)) show(false);
    });
  }, [api, attention, show]);

  // Marked as finished from a menu, further up the page: say where the card is.
  useEffect(() => {
    if (!card?.marked || !host || host.getBoundingClientRect().top < window.innerHeight) return;
    latest.current.offer({ id: "finished", icon: "check", text: "You finished it.", priority: 1, seconds: 20, actions: [{ label: "See what you took from it", run: () => host.scrollIntoView({ block: "center" }) }] });
    return () => latest.current.withdraw("finished");
  }, [card, host]);

  if (!card || !host) return null;
  return createPortal(
    <FinishCard
      docId={doc.id} numbers={card.numbers} goal={doc.goal ?? ""} next={card.next} onClose={() => setCard(null)}
      onKeep={(said) => r.panel.clip(`**${TAKEAWAY}**\n\n${said.replace(/([\\`*_[\]<~#])/g, "\\$1")}`)}
    />, host);
}
