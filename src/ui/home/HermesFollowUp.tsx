import { useId, useState } from "react";
import { answerHermesFollowUp, hermesFollowUp, type ActionFeedback } from "../../lib/hermesFollow";
import type { Doc, Task } from "../../lib/types";
import { useLive } from "../../lib/useLive";
import { toast } from "../toast";
import "./hermes-follow.css";

export function useHermesFollowUp(tasks: Task[], docs: Doc[]) {
  return useLive(() => hermesFollowUp(tasks, docs).catch(() => null), [tasks, docs], null);
}

const answers = [["Yes", "helpful"], ["No", "unhelpful"], ["Too long", "too-long"], ["Dismiss", null]] as const;

export function HermesFollowUp({ task }: { task: Task }) {
  const title = useId(), [saving, setSaving] = useState(false);
  async function answer(rating: ActionFeedback | null) {
    setSaving(true);
    try {
      const accepted = await answerHermesFollowUp(task, rating);
      if (accepted && rating) toast("Feedback saved on this device");
    } catch {
      toast("Couldn’t save your choice. Try again.", true);
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="today-part hermes-follow" aria-labelledby={title}>
      <small>Hermes follow-up</small>
      <h2 id={title}>Did “<bdi>{task.text}</bdi>” help?</h2>
      <div>
        {answers.map(([label, rating]) => (
          <button key={label} type="button" className={rating ? "btn" : "btn ghost"} disabled={saving} onClick={() => void answer(rating)}>{label}</button>
        ))}
      </div>
    </section>
  );
}
