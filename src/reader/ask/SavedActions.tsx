// The person's own questions that they also want for selected words: each a button behind the ⋯ of the selection
// toolbar. Pressing one opens Ask AI and asks it about those words.
import type { SavedQuestion } from "../../lib/types";
import { useAiHold } from "../../lib/aiHold";
import { usePassageAction, useReader } from "../reader";

export function SavedActions() {
  const r = useReader(), hold = useAiHold(r.doc);
  if (!r.settings.ai.enabled || hold) return null;
  return <>{(r.settings.questions ?? []).filter((q) => q.inToolbar).map((q, i) => <Action key={q.id} q={q} order={20 + i} />)}</>;
}

function Action({ q, order }: { q: SavedQuestion; order: number }) {
  const r = useReader();
  usePassageAction({ id: `question:${q.id}`, label: q.name, icon: "sparkles", title: q.ask, more: true, run: (a) => r.panel.ask(q.ask, "ask", { text: a.words ?? a.text, section: a.section, start: a.start }) }, order);
  return null;
}
