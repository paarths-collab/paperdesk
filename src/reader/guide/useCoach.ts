import { useEffect, useMemo, useRef, useState } from "react";
import { useAiHold } from "../../lib/aiHold";
import { db } from "../../lib/db";
import { allowItem, askCoach } from "../../lib/hermes";
import type { HermesBrief } from "../../lib/hermesContract";
import { edition, readGrant, revokeGrant, type Limit } from "../../lib/hermesGrants";
import { coachDetails, usePatterns } from "../../lib/hermesLearning";
import { saveHermesMemory, useHermesMemory, type HermesMemory } from "../../lib/hermesMemory";
import { isOnline } from "../../lib/online";
import { dayKey } from "../../lib/recall";
import { useLive } from "../../lib/useLive";
import { useWorkspaceAccess } from "../../lib/workspace";
import { offered, tooSoon, watchSections } from "../check/after";
import type { Passage } from "../hermes/HermesCoach";
import { passageHere } from "../passage";
import { useReader } from "../reader";
import { watchParagraphs } from "./checkpoints";

const OFFER = "coach-ready";
export interface Lesson {
  passage: Passage; title: string; brief: HermesBrief;
  card?: "saved" | "skipped"; action?: "saved" | "skipped";
}

export function useCoach() {
  const r = useReader(), { doc, api, attention, settings, withdraw } = r;
  const memory = useHermesMemory(), hold = useAiHold(doc), workspace = useWorkspaceAccess();
  const allowed = !!api && workspace && settings.ai.enabled && memory.enabled && !hold && settings.ai.share !== "passage";
  const patterns = usePatterns(allowed ? memory : { ...memory, enabled: false }, doc.id);
  const details = coachDetails(memory, patterns);
  const day = dayKey(Date.now());
  const stored = useLive(async () => allowed ? readGrant(db(), doc.id).catch(() => null) : null, [allowed, doc.id, day], null);
  const matches = useMemo(() => stored && stored.edition === edition(doc), [stored?.edition, doc.id, doc.addedAt, doc.goal, doc.text, doc.html]);
  const grant = matches ? stored : null;
  const [remember, rememberChoice] = useState(false), [chosen, setLimit] = useState<Limit>(3);
  const [visit, setVisit] = useState(false), [paused, pause] = useState(false);
  const [busy, setBusy] = useState(false), [message, tell] = useState("");
  const [lessons, setLessons] = useState<Lesson[]>([]), [index, select] = useState(0);
  const [attempts, setAttempts] = useState(0), count = useRef(0), request = useRef<AbortController | null>(null);
  const seen = useRef(new Set<number>()), latest = useRef(r);
  const limit = grant?.limit ?? chosen, used = grant?.used ?? attempts;
  const active = allowed && !paused && (!!grant || visit) && (used < limit || busy);
  latest.current = r;
  const cancel = () => {
    setBusy(false);
    request.current?.abort(); request.current = null;
    withdraw(OFFER);
  };
  const stop = () => {
    pause(true); setVisit(false); cancel(); rememberChoice(false);
    if (grant) void revokeGrant(doc.id).then(() => tell("Permission removed for this item."),
      () => tell("Couldn’t remove permission. Coaching is paused here. Revoke it in Learning settings."));
  };
  useEffect(() => {
    cancel(); setVisit(false); pause(false); setLessons([]); tell(""); select(0);
    return () => { request.current?.abort(); request.current = null; withdraw(OFFER); };
  }, [allowed, api, doc.id, doc.text, doc.html, doc.goal, memory.profile, memory.shareLearning, settings.ai.share, withdraw]);
  useEffect(() => {
    if (!grant) return;
    setVisit(false);
    return () => cancel();
  }, [grant?.token]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden && request.current) { cancel(); pause(true); tell("Coaching paused while the reader was hidden."); }
    };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [withdraw]);

  const start = async () => {
    if (!allowed || busy || used >= limit) return;
    tell("");
    if (!grant && remember) {
      setBusy(true);
      try { await allowItem(doc, memory, chosen); }
      catch (e) { tell((e as Error).message); return; }
      finally { setBusy(false); }
    } else if (!grant) setVisit(true);
    pause(false);
  };
  const adjust = async (patch: Pick<Partial<HermesMemory>, "learn" | "shareLearning" | "difficulty">) => {
    try { await saveHermesMemory(patch); }
    catch { tell("Couldn’t save this choice. Check your browser storage."); }
  };

  const coach = async (start: number, end: number, manual: boolean) => {
    if (!active || !api || !attention || request.current || (grant ? used : count.current) >= limit || document.hidden) return;
    if (grant && !manual && (grant.stops.includes(end) || Date.now() - grant.last < 240_000)) return;
    if (!isOnline()) { tell("You’re offline. Coaching is paused."); pause(true); return; }
    const from = manual ? start : Math.max(start, end - 4000);
    const words = api.text().slice(from, Math.min(from + 4000, end));
    if (!words.trim()) return;
    const passage: Passage = { at: from, words, selected: false, clipped: end - start > 4000, highlightId: "" };
    const input = { passage: words, goal: (doc.goal || "").slice(0, 300), question: "", ...details };
    const controller = new AbortController();
    request.current = controller;
    if (!grant) setAttempts(++count.current);
    setBusy(true); tell("");
    if (!manual) {
      offered(attention);
      r.offer({ id: OFFER, text: "Hermes is reviewing the section you read…", icon: "sparkles",
        actions: [{ label: "Stop coaching", run: stop }], onDismiss: stop, no: "Stop coaching" });
    }
    try {
      const brief = await askCoach(doc, input, controller.signal, grant ? { token: grant.token, stop: manual ? undefined : end } : undefined);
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
            ...(grant || count.current < limit ? [{ label: "Stop coaching", run: stop }] : [])] });
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        cancel(); pause(true); tell((e as Error).message);
        if (!manual) latest.current.toast("Hermes paused. See Coach in the reading guide.", true);
      }
    } finally {
      if (request.current === controller) {
        request.current = null; setBusy(false);
        if (!grant && count.current >= limit) setVisit(false);
      }
    }
  };
  const send = useRef(coach);
  send.current = coach;
  useEffect(() => {
    if (!active || !api || !attention) return;
    const ready = (start: number, end: number) => {
      const now = latest.current;
      if (now.sheet || now.offers.length || document.hidden || request.current || tooSoon(attention) || seen.current.has(end) ||
          document.documentElement.dataset.focus === "on") return;
      seen.current.add(end);
      void send.current(start, end, false);
    };
    const sections = watchSections(api, attention, (s, from) => ready(Math.max(s.start, from ?? s.start), s.end));
    const paragraphs = watchParagraphs(api, attention, ready);
    return () => { sections(); paragraphs(); };
  }, [active, api, attention, grant?.token]);

  const here = () => {
    const p = passageHere(r);
    if (p) void coach(p.start, p.end, true);
    else tell("No paragraph found here. Try a different part of the text.");
  };
  const handle = (kind: "card" | "action", value: "saved" | "skipped") => {
    setLessons((all) => all.map((lesson, n) => n === index ? { ...lesson, [kind]: value } : lesson));
  };
  return { memory, hold, allowed, active, busy, used, lessons, index, select, message, here, handle, stop,
    start, limit, setLimit, grant, remember, rememberChoice, patterns, details, adjust };
}

export type Coaching = ReturnType<typeof useCoach>;
