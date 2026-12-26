// "Translate" for selected words: only those are sent. Kept with the item, so the same words are free the next time.
import { useEffect, useState } from "react";
import { useAiUsage } from "../../lib/ai";
import { answersFor, answersLeft, askParts, codeOf, keepParts, keptPart, MOST_ANSWERS, type Kept, type Target } from "../../lib/translate";
import { AiBy, AiProblem, AiWait, useAiTask } from "../../ui/AiTask";
import { useAiHelp } from "../aiHelp";
import { useReader } from "../reader";
import { Sheet } from "../sheet";
import { Icon } from "../shared";
import { LanguagePick } from "./LanguageSheet";

export function PassageSheet({ text }: { text: string }) {
  const r = useReader(), help = useAiHelp(), task = useAiTask<string>();
  const [lang, setLang] = useState(r.settings.translateTo || "Hindi"), [kept, setKept] = useState<Kept | null>(null), usage = useAiUsage();
  const [answers, setAnswers] = useState(() => answersFor(text));
  const target: Target = { mode: "translate", lang: lang.trim() };
  useEffect(() => {
    let live = true;
    task.reset();
    setKept(null);
    void keptPart(r.doc.id, target, text).then((k) => { if (live && k) setKept(k); }, () => {});
    return () => { live = false; };
  }, [lang, text]); // eslint-disable-line react-hooks/exhaustive-deps
  // What was done before a failure isn't asked for, or counted, again.
  useEffect(() => {
    let live = true;
    void answersLeft(r.doc.id, target, text).then((n) => { if (live) setAnswers(n); }, () => {});
    return () => { live = false; };
  }, [lang, text, task.state]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = usage?.[r.settings.ai.model], left = count ? Math.max(0, count.limit - count.used) : null;
  /** Why this much can't be asked for at once ("" when it can). */
  const tooMuch = answers > MOST_ANSWERS ? `That is too much to translate at once: about ${answers} AI answers, and ${MOST_ANSWERS} is the most. Select less.`
    : left !== null && answers > left ? `That needs about ${answers} AI ${answers === 1 ? "answer" : "answers"}, and you have ${left} left today. Select less, or come back tomorrow.` : "";
  const ask = () => void task.run(async (signal) => {
    const out = await askParts([text], target, (quoted) => help.context(help.share === "passage" ? { text: "", passage: { text: quoted } } : { text: quoted, at: 0 }), signal, undefined, r.doc.id);
    await keepParts(r.doc.id, target, [[text, out.parts[0]]], out.by).catch(() => {});
    if (target.mode === "translate" && target.lang !== r.settings.translateTo) r.onSettings({ translateTo: target.lang });
    return { data: out.parts[0], by: out.by };
  });
  const found = task.state === "done" ? { text: task.data, by: task.by } : kept;
  return (
    <Sheet id="translate" title="Translate">
      <p className="lg-quote" tabIndex={0}>{text}</p>
      <LanguagePick value={lang} onChange={setLang} />
      <div aria-live="polite">{found && <p className="lg-out" dir="auto" lang={codeOf(lang) || undefined}>{found.text}</p>}</div>
      {found && <AiBy by={found.by} />}
      {task.state === "asking" && <AiWait onStop={task.stop}>Translating…</AiWait>}
      {task.state === "failed" && <AiProblem error={task.error} onRetry={tooMuch ? undefined : ask} />}
      {!found && task.state !== "asking" && (help.ready
        ? tooMuch ? <p className="rx-note" role="status">{tooMuch}</p> : <button type="button" className="rx-btn is-main" disabled={!lang.trim()} onClick={ask}><Icon name="globe" />Translate</button>
        : <p className="rx-note">{help.why}</p>)}
      {!found && help.ready && !tooMuch && answers > 1 && <p className="rx-note">All of it is translated, in about {answers} AI answers.</p>}
    </Sheet>
  );
}
