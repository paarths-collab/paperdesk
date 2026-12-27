import { useEffect, useRef, useState } from "react";
import { useAiHold } from "../../lib/aiHold";
import { useHermesMemory, type HermesMemory } from "../../lib/hermesMemory";
import { dayKey } from "../../lib/recall";
import { prefs } from "../../ui/prefs";
import { offered, tooSoon, watchSections } from "../check/after";
import { written, type Written } from "../formulas";
import { passageHere } from "../passage";
import { useCommand, usePassageAction, useReader } from "../reader";
import { Preview } from "./Preview";
import "./hermes.css";

const OFFER = "hermes", QUIET = "reader:no-hermes", LIMIT = 4000;
export interface Passage extends Written {
  selected: boolean;
  highlightId: string;
  clipped: boolean;
}

export function HermesCoach({ automatic = false }: { automatic?: boolean } = {}) {
  const r = useReader(), memory = useHermesMemory(), hold = useAiHold(r.doc);
  const active = r.api && memory.enabled && r.settings.ai.enabled && !hold;
  useEffect(() => {
    if (!active && r.sheet === "hermes") r.setSheet(null);
  }, [active, r.sheet, r.setSheet]);
  return active ? <Coach key={r.doc.id} memory={memory} automatic={automatic} /> : null;
}

function Coach({ memory, automatic }: { memory: HermesMemory; automatic: boolean }) {
  const r = useReader(), { api, attention, withdraw, sheet } = r;
  const [passage, setPassage] = useState<Passage | null>(null);
  const onlySelection = r.settings.ai.share === "passage";
  const open = (start: number, end: number, selected: boolean, highlightId = "") => {
    if (!api || (onlySelection && !selected)) return false;
    // An explicit selection is always exact, even when it covers only part of a formula.
    const raw = selected ? { at: start, words: api.text().slice(start, end) } : written(api, start, end);
    const words = raw.words.slice(0, LIMIT);
    if (!words.trim()) { r.toast("Select a passage with some words first."); return false; }
    setPassage({ ...raw, words, selected, highlightId, clipped: raw.words.length > LIMIT });
    r.setSheet("hermes");
    return true;
  };
  usePassageAction({
    id: "hermes", label: "Hermes", icon: "sparkles", title: "Ask Hermes about these words", more: true,
    run: (anchor, h) => open(anchor.start, anchor.end, true, h?.id),
  }, 19);
  useCommand("hermes", (arg) => {
    if (onlySelection) return false;
    const p = passageHere(r, arg);
    return !!p && open(p.start, p.end, false);
  });

  // The invitation is entirely local. Only the preview's submit button contacts Hermes.
  const latest = useRef(r), seen = useRef(new Set<number>()), alternate = useRef(false);
  latest.current = r;
  const on = memory.prompts && !onlySelection && !automatic;
  useEffect(() => {
    if (!api || !attention || !on) return;
    const stop = watchSections(api, attention, (s) => {
      const now = latest.current;
      if (now.sheet || now.offers.length || tooSoon(attention) || seen.current.has(s.start) ||
          prefs.get(QUIET) === dayKey(Date.now())) return;
      seen.current.add(s.start);
      if (now.settings.recall.questions || now.visit?.preset.questions) {
        alternate.current = !alternate.current;
        if (!alternate.current) return;
      }
      offered(attention);
      now.offer({
        id: OFFER, icon: "sparkles", priority: -2, seconds: 35,
        text: "Ask Hermes for one idea to remember or try?",
        actions: [
          { label: "Preview", run: () => latest.current.run("hermes", { offset: Math.max(s.start, s.end - LIMIT), end: s.end }) },
          { label: "Not today", run: () => prefs.set(QUIET, dayKey(Date.now())) },
        ],
      });
    });
    return () => { stop(); withdraw(OFFER); };
  }, [api, attention, on, withdraw]);
  useEffect(() => {
    if ((sheet || r.offers.length > 1) && r.offers.some((o) => o.id === OFFER)) withdraw(OFFER);
    if (sheet !== "hermes") setPassage(null);
    else if (onlySelection && !passage?.selected) r.setSheet(null);
  }, [sheet, r.offers, withdraw, onlySelection, passage, r.setSheet]);

  return sheet === "hermes" && passage && (!onlySelection || passage.selected)
    ? <Preview key={r.settings.ai.share} passage={passage} memory={memory} /> : null;
}
