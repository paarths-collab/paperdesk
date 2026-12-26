// What the AI wrote for one question: the answer with the passages its marks open, and what can be done with it.
import { useEffect, useMemo } from "react";
import { withNotes, withoutMarks } from "../../lib/cited";
import { engineName, type AiModel } from "../../lib/ai";
import type { Turn } from "../../lib/chats";
import { Answer, type AnswerSource } from "../../ui/Answer";
import { canSpeak, langFor, useVoice } from "../../ui/practice/speak";
import { hrefFor } from "../../ui/router";
import { useReader } from "../reader";
import { Icon } from "../shared";
import { spokenAnswer, voiceName } from "./aloud";
import { findPart, passageWords, placeInPage } from "./material";
import { SaveQuestion } from "./SaveQuestion";

interface Props {
  turn: Turn;
  busy: boolean;
  /** Before jumping to a passage (a panel covering the text gets out of the way). */
  onJump(): void;
  onDeeper(model: AiModel): void;
  clip(md: string): Promise<void>;
  clipText(input: { question: string; quote?: string; answer: string; sources: { title: string; url: string }[]; modelName: string }): string;
  /** The tab is in sight. */
  shown: boolean;
}

export function Reply({ turn: t, busy, onJump, onDeeper, clip, clipText, shown }: Props) {
  const r = useReader(), api = r.api;
  const sources = useMemo<AnswerSource[] | undefined>(() => api && t.parts?.length ? t.parts.map((kept) => {
    const part = findPart(api, kept), text = passageWords(api, part);
    return { text, title: api.sectionAt(part[0]), go: (place) => { onJump(); api.revealRange(...placeInPage(api, part, text, place)); } };
  }) : undefined, [api, t.parts]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {t.text && t.state !== "error" && <Answer text={t.text} sources={sources} done={t.state !== "asking"} />}
      {t.state === "done" && t.by && (
        <Done t={t} busy={busy} onDeeper={onDeeper} shown={shown}
          clip={() => {
            const note = t.parts?.length ? withNotes(t.text, t.parts.length, (p, n) => {
              const kept = t.parts![p], words = (api ? passageWords(api, api ? findPart(api, kept) : kept) : kept[2]).replace(/\s+/g, " ");
              return `> [${n}] “${words.length > 120 ? `${words.slice(0, 120).replace(/\s+\S*$/, "")}…` : words}” [Go there](${hrefFor.passage(r.doc.id, { offset: kept[0], snippet: kept[2] })})`;
            }) : withoutMarks(t.text);
            clip(clipText({ question: t.question, quote: t.passage?.text, answer: note, sources: t.sources ?? [], modelName: t.by!.model })).then(() => r.toast("Clipped to your notepad"), () => r.toast("Couldn’t clip to the notepad"));
          }} />
      )}
    </>
  );
}

function Done({ t, busy, onDeeper, clip, shown }: { t: Turn; busy: boolean; onDeeper(model: AiModel): void; clip(): void; shown: boolean }) {
  const r = useReader();
  const picked = r.settings.voice;
  const hindi = /[\u0900-\u097f]/.test(t.text), lang = langFor(t.text, hindi ? "hi" : r.doc.lang);
  return (
    <>
      {t.incomplete && <p className="rp-meta">The answer hit its length limit and was cut short.</p>}
      {t.partial && <p className="rp-meta rp-partial">This text is long, so the AI saw only parts of it.</p>}
      {!!t.sources?.length && (
        <div className="rp-sources">
          <p className="rp-label">Sources</p>
          <ul>{t.sources.filter((s) => /^https?:\/\//i.test(s.url)).map((s, i) => <li key={i}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title || s.url}<Icon name="external" /></a></li>)}</ul>
        </div>
      )}
      <p className="rp-meta rp-engine">{t.by!.model} · {engineName(t.by!.engine)}{t.web ? " · web search" : ""}</p>
      <div className="rp-actions">
        <button type="button" className="kit-btn" onClick={clip}><Icon name="clip" />Clip to note</button>
        <button type="button" className="kit-btn" onClick={() => {
          const p = navigator.clipboard?.writeText(withoutMarks(t.text));
          if (p) p.then(() => r.toast("Answer copied"), () => r.toast("Copy blocked by the browser")); else r.toast("Copy blocked by the browser");
        }}><Icon name="copy" />Copy</button>
        {canSpeak() && <ReadAloud answer={t.text} lang={lang} picked={picked} shown={shown} />}
        {t.options.model === "quick" && !t.web && <button type="button" className="kit-btn" disabled={busy} onClick={() => onDeeper("deeper")}><Icon name="sparkles" />Ask Deeper</button>}
        {!t.byButton && <SaveQuestion ask={t.question} />}
      </div>
    </>
  );
}

/** Stops whichever answer is being read out, so that its button says so. */
let stopLast: (() => void) | null = null;

function ReadAloud({ answer, lang, picked, shown }: { answer: string; lang: string; picked: { name: string; rate: number }; shown: boolean }) {
  const r = useReader(), name = () => voiceName(lang, picked.name);
  const voice = useVoice({ ...r.settings.voice, name: name() ?? "" });
  useEffect(() => { if (!shown && voice.on) voice.stop(); }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button type="button" className="kit-btn" onClick={() => {
      if (voice.on) return voice.stop();
      if (name() === null) return r.toast("This device has no voice of its own for this language. Pick one under Listen.");
      r.api?.narrator.pause();
      stopLast?.();
      stopLast = voice.stop;
      voice.start(spokenAnswer(answer), lang);
    }}><Icon name={voice.on ? "stop" : "headphones"} />{voice.on ? "Stop reading" : "Read aloud"}</button>
  );
}
