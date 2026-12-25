// The reader's ⋯ menu (Pocket's top bar, Studio's strip): the view's own items, then Open original
// and Copy for ChatGPT. Anything hidden from the bars stays reachable here.
import { useEffect, useRef } from "react";
import type { Doc } from "../lib/types";
import { copyForChatGpt } from "../lib/ai";
import { Icon } from "./shared";

export interface MenuItem { label: string; icon: string; run(): void }

export function copyArticleForChatGpt(doc: Doc, text: string, toast: (m: string) => void, question?: string) {
  copyForChatGpt({ title: doc.title || "Untitled", url: doc.url || undefined, text, question }).then(
    () => toast("Copied for ChatGPT. Paste it into ChatGPT or Codex."),
    (e) => toast(e instanceof Error && e.message ? e.message : "Copy blocked by the browser"),
  );
}

export function ReaderMenu({ doc, items, articleText, toast, onClose }: { doc: Doc; items: MenuItem[]; articleText(): string; toast(m: string): void; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    // Back to the ⋯ button, so what opens next knows where to give the focus back to.
    return () => { if (before?.isConnected && document.activeElement === document.body) before.focus({ preventScroll: true }); };
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    const all = [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") { e.preventDefault(); all[(i + 1) % all.length]?.focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); all[(i - 1 + all.length) % all.length]?.focus(); }
    if (e.key === "Escape") { e.stopPropagation(); onClose(); }
  };
  const pick = (fn: () => void) => () => { onClose(); fn(); };
  return (
    <div className="rd-menu" role="menu" aria-label="More" ref={ref} onKeyDown={onKey}>
      {items.map((it) => (
        <button key={it.label} role="menuitem" type="button" onClick={pick(it.run)}><Icon name={it.icon} />{it.label}</button>
      ))}
      {doc.url && /^https?:\/\//i.test(doc.url) && (
        <a role="menuitem" href={doc.url} target="_blank" rel="noopener noreferrer" onClick={onClose}><Icon name="external" />Open original</a>
      )}
      {!doc.noAi && <button role="menuitem" type="button" onClick={pick(() => copyArticleForChatGpt(doc, articleText(), toast))}><Icon name="copy" />Copy for ChatGPT</button>}
    </div>
  );
}
