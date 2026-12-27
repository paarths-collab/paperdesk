import { useEffect, useRef, useState } from "react";
import { useAiHold } from "../../lib/aiHold";
import { askCoach } from "../../lib/hermes";
import type { HermesBrief } from "../../lib/hermesContract";
import { hermesContext, hermesPreference, useHermesMemory } from "../../lib/hermesMemory";
import { isOnline } from "../../lib/online";
import { useWorkspaceAccess } from "../../lib/workspace";
import { offered, tooSoon, watchSections } from "../check/after";
import type { Passage } from "../hermes/HermesCoach";
import { passageHere } from "../passage";
import { useReader } from "../reader";

const OFFER = "coach-ready";
export const MAX_REQUESTS = 3;
export interface Lesson {
  passage: Passage; title: string; brief: HermesBrief;
  card?: "saved" | "skipped"; action?: "saved" | "skipped";
}

/** The permission, requests and results belong to this open item only. A link,
 * an old preference or an invitation to preview can never grant permission. */
export function useCoach() {
  const r = useReader(), { doc, api, attention, settings, withdraw } = r;
  const memory = useHermesMemory(), hold = useAiHold(doc), workspace = useWorkspaceAccess();
  const allowed = !!api && workspace && settings.ai.enabled && memory.enabled && !hold && settings.ai.share !== "passage";
  const [active, setActive] = useState(false), [busy, setBusy] = useState(false), [message, tell] = useState("");
  const [lessons, setLessons] = useState<Lesson[]>([]), [index, select] = useState(0);
  const [used, setUsed] = useState(0), count = useRef(0), request = useRef<AbortController | null>(null);
  const seen = useRef(new Set<number>()), latest = useRef(r);
  latest.current = r;
  const stop = () => {
    setActive(false); setBusy(false);
    request.current?.abort(); request.current = null;
    withdraw(OFFER);
  };
  useEffect(() => {
    stop(); setLessons([]); tell(""); select(0);
    return () => { request.current?.abort(); request.current = null; withdraw(OFFER); };
  }, [allowed, api, doc.id, doc.html, doc.goal, memory.profile, settings.ai.share, withdraw]);
  useEffect(() => {
    const hide = () => { if (document.hidden && request.current) { stop(); tell("Coaching paused while the reader was hidden."); } };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [withdraw]);

  const coach = async (start: number, end: number, manual: boolean) => {
    if (!active || !allowed || !api || !attention || request.current || count.current >= MAX_REQUESTS || document.hidden) return;
    if (!isOnline()) { tell("You’re offline. Coaching is paused."); stop(); return; }
    const from = manual ? start : Math.max(start, end - 4000);
    const words = api.text().slice(from, Math.min(from + 4000, end));
    if (!words.trim()) return;
    const passage: Passage = { at: from, words, selected: false, clipped: end - start > 4000, highlightId: "" };
    const input = { passage: words, goal: (doc.goal || "").slice(0, 300), question: "", memory: hermesContext(memory), preferred: hermesPreference(memory) };
    const controller = new AbortController();
    request.current = controller;
    setUsed(++count.current); setBusy(true); tell("");
    if (!manual) {
      offered(attention);
      r.offer({ id: OFFER, text: "Hermes is reviewing the section you read…", icon: "sparkles",
        actions: [{ label: "Stop coaching", run: stop }], onDismiss: stop, no: "Stop coaching" });
    }
    try {
      const brief = await askCoach(doc, input, controller.signal);
      if (controller.signal.aborted) return;
      withdraw(OFFER);
      if (!brief) { tell("No useful suggestion for this passage. Keep reading."); return; }
      setLessons((old) => [{ passage, title: api.sectionAt(start), brief }, ...old]);
      select(0);
      const now = latest.current;
      if (!manual && !now.sheet && !now.offers.some((o) => o.id !== OFFER) && !document.hidden) {
        now.offer({ id: OFFER, icon: "sparkles", seconds: 45, text: "Hermes found an idea in this section",
          detail: brief.insight.length > 110 ? brief.insight.slice(0, 107) + "…" : brief.insight,
          actions: [{ label: "Review", run: () => latest.current.run("learning", { text: "coach" }) },
            ...(count.current < MAX_REQUESTS ? [{ label: "Stop coaching", run: stop }] : [])] });
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        stop(); tell((e as Error).message);
        if (!manual) latest.current.toast("Hermes paused. See Coach in the reading guide.", true);
      }
    } finally {
      if (request.current === controller) {
        request.current = null; setBusy(false);
        if (count.current >= MAX_REQUESTS) setActive(false);
      }
    }
  };
  const send = useRef(coach);
  send.current = coach;
  useEffect(() => {
    if (!active || !allowed || !api || !attention) return;
    return watchSections(api, attention, (s, from) => {
      const now = latest.current;
      if (now.sheet || now.offers.length || document.hidden || request.current || tooSoon(attention) || seen.current.has(s.start)) return;
      seen.current.add(s.start);
      void send.current(Math.max(s.start, from ?? s.start), s.end, false);
    });
  }, [active, allowed, api, attention]);

  const here = () => {
    const p = passageHere(r);
    if (p) void coach(p.start, p.end, true);
    else tell("No paragraph found here. Try a different part of the text.");
  };
  const handle = (kind: "card" | "action", value: "saved" | "skipped") => {
    setLessons((all) => all.map((lesson, n) => n === index ? { ...lesson, [kind]: value } : lesson));
  };
  return { memory, hold, allowed, active, busy, used, lessons, index, select, message, here, handle, stop,
    start: () => { if (allowed && used < MAX_REQUESTS) { setActive(true); tell(""); } } };
}

export type Coaching = ReturnType<typeof useCoach>;
