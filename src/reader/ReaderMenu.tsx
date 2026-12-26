// The reader's ⋯ menu (Pocket's top bar, Studio's strip): what the bars have no button for, in short groups, then
// the original (the web page, or the file kept on this device) and Copy for ChatGPT. A button taken out of a bar (Layout) appears here, so nothing gets lost.
import { Fragment, useEffect, useRef } from "react";
import type { Doc } from "../lib/types";
import { copyForChatGpt } from "../lib/ai";
import { openOriginal } from "../lib/original";
import { getFile } from "../lib/study";
import { useLive } from "../lib/useLive";
import { useAiHold } from "../lib/aiHold";
import { Icon } from "./shared";
import { backToOpener } from "../ui/focusTrap";
import { hasPages } from "./pages/Original";

export interface MenuItem { label: string; icon: string; run(): void }
/** Items that belong together. `false` is one that isn't needed now: it has a button in a bar, or nothing handles it. */
export type MenuGroup = (MenuItem | false)[];

export function copyArticleForChatGpt(doc: Doc, text: string, toast: (m: string) => void, question?: string) {
  copyForChatGpt({ title: doc.title || "Untitled", url: doc.url || undefined, text, question }).then(
    () => toast("Copied for ChatGPT. Paste it into ChatGPT or Codex."),
    (e) => toast(e instanceof Error && e.message ? e.message : "Copy blocked by the browser"),
  );
}

export function ReaderMenu({ doc, groups, articleText, toast, onClose }: { doc: Doc; groups: MenuGroup[]; articleText(): string; toast(m: string): void; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const hold = useAiHold(doc);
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
  // Back to ⋯ first, so that what opens next knows where to give the keyboard back to.
  const pick = (fn: () => void) => () => { backToOpener(ref.current?.parentElement); onClose(); fn(); };
  const shown = groups.map((g) => g.filter((it) => !!it)).filter((g) => g.length);
  // Where the pages can be seen, the page on the web and the file are in that view, so this list stays short.
  const elsewhere = hasPages(doc.extractor);
  const original = !elsewhere && !!doc.url && /^https?:\/\//i.test(doc.url);
  const kept = useLive(() => getFile(doc.id).catch(() => undefined), [doc.id], undefined), file = elsewhere ? undefined : kept;
  return (
    <div className="rd-menu" role="menu" aria-label="More" ref={ref} onKeyDown={onKey}>
      {shown.map((items, i) => (
        <Fragment key={items[0].label}>
          {i > 0 && <hr role="separator" />}
          {items.map((it) => <button key={it.label} role="menuitem" type="button" onClick={pick(it.run)}><Icon name={it.icon} />{it.label}</button>)}
        </Fragment>
      ))}
      {(original || file || !hold) && <hr role="separator" />}
      {original && <a role="menuitem" href={doc.url} target="_blank" rel="noopener noreferrer" onClick={onClose}><Icon name="external" />Open original</a>}
      {file && <button role="menuitem" type="button" onClick={pick(() => openOriginal(file, doc.extractor.startsWith("pdf")))}><Icon name="external" />Open the original file</button>}
      {!hold && <button role="menuitem" type="button" onClick={pick(() => copyArticleForChatGpt(doc, articleText(), toast))}><Icon name="copy" />Copy for ChatGPT</button>}
    </div>
  );
}
