import { useService, voiceName } from "../lib/service";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { AiEffort, AiModel } from "../lib/types";
import { textModels, type AiPreferences } from "../lib/aiCatalog";
import { Icon } from "./icons";
import { useVoiceInput, VoiceCard } from "./VoiceInput";

export interface ChatOptions { model: AiModel; modelId?: AiPreferences["quick"]; effort: AiEffort }
export function useChatOptions(defaults?: { model?: AiModel; effort?: AiEffort } | null) {
  const [choice, setChoice] = useState<ChatOptions>({ model: defaults?.model ?? "quick", effort: defaults?.effort ?? "auto" });
  useEffect(() => {
    setChoice({ model: defaults?.model ?? "quick", effort: defaults?.effort ?? "auto" });
  }, [defaults?.model, defaults?.effort]);
  return [choice, setChoice] as const;
}

const efforts: AiEffort[] = ["auto", "none", "low", "medium", "high"];
const effortLabels = { auto: "Auto", none: "None", low: "Low", medium: "Medium", high: "High" };

interface Props {
  options: ChatOptions;
  onOptions: (value: ChatOptions) => void;
  draft: string;
  onDraft: (value: string) => void;
  placeholder: string;
  input: RefObject<HTMLTextAreaElement | null>;
  busy: boolean;
  stop: () => void;
  web?: boolean;
  toggleWeb?: () => void;
  noteId?: string;
  id?: string;
  voiceEnabled?: boolean;
  alwaysExpanded?: boolean;
}

export function ChatInput({ options, onOptions, draft, onDraft, placeholder, input, busy, stop, web,
  toggleWeb, noteId = "", id, voiceEnabled = true, alwaysExpanded = false }: Props) {
  const [menu, setMenu] = useState(false);
  const [focused, setFocused] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const voice = useVoiceInput(noteId, async text => {
    onDraft(draft + (draft && !/\s$/.test(draft) ? " " : "") + text);
    setFocused(true);
  });
  const speaking = voice.phase !== "idle";
  const expanded = alwaysExpanded || !!draft || focused || busy || menu || !voiceEnabled;
  // Another service has only the models its owner named: OpenAI’s names, thinking effort and web search aren’t offered.
  const service = useService();
  const selected = service.openAi ? textModels.find(m => m.id === options.modelId) : undefined;
  const label = selected?.name ?? (web ? "Web" : options.model === "deeper" ? "Deeper" : "Quick");
  const available = efforts.filter(e => e !== "none" || selected?.allowNone !== false);
  const next = available[(available.indexOf(options.effort) + 1) % available.length];
  const wasSpeaking = useRef(false);
  useLayoutEffect(() => {
    const area = input.current;
    if (!area) return;
    if (wasSpeaking.current && !speaking) {
      area.focus({ preventScroll: true });
      area.setSelectionRange(area.value.length, area.value.length);
    }
    wasSpeaking.current = speaking;
    area.style.height = "auto";
    area.style.height = expanded ? Math.min(134, Math.max(23, area.scrollHeight)) + "px" : "23px";
  }, [draft, input, expanded, speaking]);
  useEffect(() => {
    if (menu) list.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }, [menu]);
  function choose(model: AiModel, pick?: typeof textModels[number]) {
    onOptions({ model, modelId: pick?.id,
      effort: options.effort === "none" && pick?.allowNone === false ? "low" : options.effort });
    setMenu(false); input.current?.focus({ preventScroll: true });
  }

  return <div className="chat-input" data-expanded={expanded} onFocus={() => setFocused(true)}
    onMouseDown={e => {
      // Preserve the textarea and mobile keyboard while clicking toolbar actions.
      if ((e.target as Element).closest("button")) e.preventDefault();
    }}
    onBlur={e => {
      const box = e.currentTarget;
      if (box.contains(e.relatedTarget)) return;
      setMenu(false);
      // Smaller only once the press that took the focus is over: it would move what is being pressed from under the finger.
      setTimeout(() => setFocused(box.contains(document.activeElement)), 200);
    }}
    onKeyDown={e => {
      if (e.key !== "Escape") return;
      if (alwaysExpanded && !menu) return;
      e.stopPropagation();
      if (menu) { setMenu(false); trigger.current?.focus(); }
      else (e.target as HTMLElement).blur();
    }}>
    {speaking && <VoiceCard voice={voice} />}
    <div className="chat-shell" hidden={speaking}>
      <textarea ref={input} id={id} rows={1} aria-label="Your question" value={draft} placeholder={placeholder}
        onChange={e => onDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault(); e.currentTarget.form?.requestSubmit();
          }
        }} />
      <div className="chat-tools">
        {expanded && <>
          <div className="chat-model" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false); }}>
            <button ref={trigger} type="button" aria-label={"Select model. Current: " + label} aria-expanded={menu}
              onClick={() => setMenu(v => !v)} title="Choose a model for this chat">
              <Icon name="sparkles" /><span>{label}</span>
            </button>
            {menu && <div className="chat-menu" role="group" aria-label="Model" ref={list}
              onKeyDown={e => {
                if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                e.preventDefault();
                const items = Array.from(e.currentTarget.querySelectorAll("button"));
                const i = items.indexOf(document.activeElement as HTMLButtonElement);
                items[(i + items.length + (e.key === "ArrowDown" ? 1 : -1)) % items.length].focus();
              }}>
              {web ? <button type="button" aria-pressed={!selected} onClick={() => choose(options.model)}>Web preset</button> :
                (["quick", "deeper"] as const).map(m => <button key={m} type="button"
                  aria-pressed={!selected && options.model === m} onClick={() => choose(m)}>{m === "quick" ? "Quick" : "Deeper"} preset</button>)}
              {service.openAi && textModels.map(m => <button key={m.id} type="button" aria-pressed={options.modelId === m.id}
                onClick={() => choose(options.model, m)}><Icon name="sparkles" />{m.name}</button>)}
              <small>Uses the {web ? "web" : options.model} allowance</small>
            </div>}
          </div>
          {service.openAi && <button type="button" className="chat-effort" aria-label={"Thinking effort: " + effortLabels[options.effort]}
            title={"Thinking effort · Switch to " + effortLabels[next]} onClick={() => onOptions({ ...options, effort: next })}>
            <svg viewBox="0 0 16 16" aria-hidden="true">{[0, 1, 2].map(i =>
              <rect key={i} x={1 + 5 * i} width="2.7" y={9 - i * 3} height={5 + i * 3} rx="1"
                opacity={i < (options.effort === "auto" ? 2 : efforts.indexOf(options.effort) - 1) ? 1 : .24} />)}</svg>
            <span key={options.effort}>{effortLabels[options.effort]}</span>
          </button>}
          <span className="chat-space" />
          {toggleWeb && service.webSearch && <button type="button" className="chat-tool" aria-label="Search the web" aria-pressed={web} title="Search the web" onClick={toggleWeb}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>
          </button>}
          {!busy && voiceEnabled && <button type="button" className="chat-tool" aria-label="Upload audio" title="Upload audio for transcription" onClick={voice.upload}><Icon name="plus" /></button>}
        </>}
        {!busy && voiceEnabled && <button className={draft.trim() ? "chat-tool" : "chat-round"} type="button"
          aria-label="Dictate question" title={`${voiceName(service) ? `Dictate with ${voiceName(service)}` : "Dictate"} · Audio stays in Recovery`} onClick={voice.record}><Icon name="mic" /></button>}
        {busy ? <button type="button" aria-label="Stop" title="Stop" className="chat-round" onClick={stop}><span className="voice-square" /></button>
          : (alwaysExpanded || !!draft.trim() || !voiceEnabled) && <button type="submit" disabled={!draft.trim()} className="chat-round" aria-label="Ask" title="Ask"><Icon name="move-up" /></button>}
      </div>
    </div>
    {voice.extras}
  </div>;
}
