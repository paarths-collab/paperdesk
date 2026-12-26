// Our own editor parts (Tiptap's ready-made versions are paid): quote cards, collapsible sections,
// Move up / Move down for the current block, and spotting a "/" command being typed.
import { Node, mergeAttributes, type Editor, type JSONContent } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { TextSelection, type EditorState } from "@tiptap/pm/state";
import type { Node as PMNodeType, Schema } from "@tiptap/pm/model";
import type { Highlight } from "../lib/types";
import { docToText, quoteHref } from "../lib/notesMarkdown";
import { getHighlight, useLive } from "./notesDeps";
import { cardColor } from "./quoteCard";

// ── Quote card ──
const dataAttr = (name: string, fallback = "") => ({
  default: fallback,
  parseHTML: (el: HTMLElement) => el.getAttribute(`data-${name}`) ?? fallback,
  renderHTML: (attrs: Record<string, unknown>) => ({ [`data-${name}`]: String(attrs[name === "highlight-id" ? "highlightId" : name === "doc-id" ? "docId" : name] ?? "") }),
});

function QuoteCardView({ node, selected }: NodeViewProps) {
  const a = node.attrs as { highlightId: string; docId: string; color: string; text: string; note: string; title: string };
  // undefined while loading; then the live highlight, or null when it has been deleted.
  // By its id alone: a highlight brought in from another reader can move from its list into the book.
  const live = useLive(
    async () => (a.highlightId ? ((await getHighlight(a.highlightId)) ?? null) : null),
    [a.highlightId],
    undefined as Highlight | null | undefined,
  );
  const gone = live === null && !!a.highlightId;
  const color = live?.color || a.color;
  const href = quoteHref(live?.docId || a.docId, a.highlightId);
  return (
    <NodeViewWrapper as="figure" className={`note-quote${selected ? " is-selected" : ""}${gone ? " is-gone" : ""}`} style={{ "--q": cardColor(color) } as React.CSSProperties} contentEditable={false} data-quote-card="">
      <blockquote>{a.text || "…"}</blockquote>
      {a.note ? <p className="note-quote-note">{a.note}</p> : null}
      <figcaption>
        <span className="note-quote-src">{a.title || "From an article"}</span>
        {gone ? <span className="note-quote-gone">The highlight was deleted; the words are kept here.</span> : null}
        {href ? <a className="note-quote-go" href={href} title="Show these words in the article" aria-label={`Show in ${a.title || "the article"}`}>↗</a> : null}
      </figcaption>
    </NodeViewWrapper>
  );
}

export const QuoteCard = Node.create({
  name: "quoteCard",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes() {
    return {
      highlightId: dataAttr("highlight-id"),
      docId: dataAttr("doc-id"),
      color: dataAttr("color", "yellow"),
      text: dataAttr("text"),
      note: dataAttr("note"),
      title: dataAttr("title"),
    };
  },
  parseHTML() { return [{ tag: "figure[data-quote-card]" }]; },
  renderHTML({ HTMLAttributes, node }) {
    return ["figure", mergeAttributes(HTMLAttributes, { "data-quote-card": "" }), ["blockquote", {}, node.attrs.text || ""], ["figcaption", {}, node.attrs.title || ""]];
  },
  addNodeView() { return ReactNodeViewRenderer(QuoteCardView); },
});

// ── A block this version doesn't know (written by a newer one) ──
// The editor can only hold what it knows, and would open such a note as an empty page. So the block is set aside
// whole, shown with its words, and put back as it was when the note is saved.
export const UnknownBlock = Node.create({
  name: "unknownBlock",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes() { return { raw: { default: null, rendered: false } }; },
  renderHTML({ node }) {
    return ["div", { class: "note-unknown" }, ["p", {}, "This part can’t be shown here. Update Paperdesk to edit it."], ["p", {}, docToText({ type: "doc", content: [node.attrs.raw] })]];
  },
});

/** The document as this editor can hold it. */
export function shelve(doc: unknown, schema: Schema): JSONContent | undefined {
  const d = doc as JSONContent | undefined;
  if (!d?.content) return d;
  const fits = (block: JSONContent) => { try { schema.nodeFromJSON(block).check(); return true; } catch { return false; } };
  return { ...d, content: d.content.map((block) => (fits(block) ? block : { type: "unknownBlock", attrs: { raw: block } })) };
}

/** And back: what was set aside stands where it stood, unchanged. */
export function unshelve(node: JSONContent): JSONContent {
  if (node.type === "unknownBlock") return node.attrs!.raw as JSONContent;
  return node.content ? { ...node, content: node.content.map(unshelve) } : node;
}

// ── Collapsible section: a title line and a body that can be folded away ──
export const CollapsibleSummary = Node.create({
  name: "collapsibleSummary",
  content: "inline*",
  defining: true,
  isolating: true,
  parseHTML() { return [{ tag: "summary" }]; },
  renderHTML() { return ["summary", { class: "note-fold-sum" }, 0]; },
});

export const CollapsibleContent = Node.create({
  name: "collapsibleContent",
  content: "block+",
  defining: true,
  isolating: true,
  parseHTML() { return [{ tag: "div[data-fold-body]" }]; },
  renderHTML() { return ["div", { "data-fold-body": "", class: "note-fold-body" }, 0]; },
});

export const Collapsible = Node.create({
  name: "collapsible",
  group: "block",
  content: "collapsibleSummary collapsibleContent",
  defining: true,
  addAttributes() {
    return { open: { default: true, parseHTML: (el) => el.hasAttribute("open"), renderHTML: (a) => (a.open ? { open: "" } : {}) } };
  },
  parseHTML() { return [{ tag: "details" }]; },
  renderHTML({ HTMLAttributes }) { return ["details", HTMLAttributes, 0]; },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      let cur = node;
      const dom = document.createElement("div");
      dom.className = "note-fold";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "note-fold-toggle";
      btn.contentEditable = "false";
      const inner = document.createElement("div");
      inner.className = "note-fold-inner";
      dom.append(btn, inner);
      const sync = () => {
        const open = cur.attrs.open !== false;
        dom.dataset.open = String(open);
        btn.setAttribute("aria-expanded", String(open));
        btn.setAttribute("aria-label", open ? "Fold this section" : "Unfold this section");
        btn.title = open ? "Fold" : "Unfold";
      };
      sync();
      btn.addEventListener("mousedown", (e) => e.preventDefault());
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        const pos = typeof getPos === "function" ? getPos() : undefined;
        if (typeof pos !== "number") return;
        const open = cur.attrs.open !== false;
        const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, open: !open }).setMeta("addToHistory", false);
        // Folding with the cursor inside would hide it: move it to the title.
        const sel = editor.state.selection;
        if (open && sel.from > pos + cur.child(0).nodeSize && sel.from < pos + cur.nodeSize) tr.setSelection(TextSelection.create(tr.doc, pos + 1 + cur.child(0).nodeSize - 1));
        editor.view.dispatch(tr);
      });
      return {
        dom,
        contentDOM: inner,
        update(n: PMNodeType) { if (n.type !== cur.type) return false; cur = n; sync(); return true; },
        stopEvent(e: Event) { return btn.contains(e.target as globalThis.Node); },
        ignoreMutation(m: MutationRecord | { type: "selection"; target: globalThis.Node }) { return m.type !== "selection" && !inner.contains(m.target); },
      };
    };
  },
  addKeyboardShortcuts() {
    return {
      // Enter in the title goes into the body (opening it).
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parent.type.name !== "collapsibleSummary") return false;
        const fold = $from.node($from.depth - 1);
        const foldPos = $from.before($from.depth - 1);
        const tr = editor.state.tr;
        if (fold.attrs.open === false) tr.setNodeMarkup(foldPos, undefined, { ...fold.attrs, open: true });
        const bodyStart = foldPos + 1 + fold.child(0).nodeSize + 1;
        tr.setSelection(TextSelection.near(tr.doc.resolve(bodyStart + 1)));
        editor.view.dispatch(tr.scrollIntoView());
        return true;
      },
      // Backspace in an empty title removes the section, keeping what was in it.
      Backspace: ({ editor }) => {
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parent.type.name !== "collapsibleSummary" || $from.parentOffset !== 0 || $from.parent.content.size) return false;
        const foldPos = $from.before($from.depth - 1);
        const fold = $from.node($from.depth - 1);
        const tr = editor.state.tr.replaceWith(foldPos, foldPos + fold.nodeSize, fold.child(1).content);
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(foldPos + 1, tr.doc.content.size))));
        editor.view.dispatch(tr.scrollIntoView());
        return true;
      },
    };
  },
});

/** A new collapsible section (title "Section" selected, so typing replaces it). */
export function insertCollapsible(editor: Editor): boolean {
  const { $from } = editor.state.selection;
  const sel = editor.state.selection;
  const at = $from.depth ? $from.after(1) : sel.from;
  const emptyPara = $from.depth === 1 && $from.parent.type.name === "paragraph" && !$from.parent.content.size;
  const from = emptyPara ? $from.before(1) : at;
  const to = emptyPara ? $from.after(1) : at;
  return editor.chain().command(({ tr, state }) => {
    const node = state.schema.nodeFromJSON({ type: "collapsible", attrs: { open: true }, content: [
      { type: "collapsibleSummary", content: [{ type: "text", text: "Section" }] },
      { type: "collapsibleContent", content: [{ type: "paragraph" }] },
    ] });
    tr.replaceWith(from, to, node);
    tr.setSelection(TextSelection.create(tr.doc, from + 2, from + 2 + "Section".length));
    tr.scrollIntoView();
    return true;
  }).focus().run();
}

// ── Move up / Move down ──
const ITEM = new Set(["listItem", "taskItem"]);
const CONTAINERS = new Set(["doc", "collapsibleContent", "blockquote"]);

/** The block the buttons move: the list item the cursor is in, else the block in the note (or in a section). */
function movable(state: EditorState): { depth: number } | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d >= 1; d--) if (ITEM.has($from.node(d).type.name)) return { depth: d };
  for (let d = $from.depth; d >= 1; d--) {
    if (CONTAINERS.has($from.node(d - 1).type.name) && $from.node(d).type.name !== "collapsibleContent") return { depth: d };
  }
  // A selected block (a quote card, a divider) at the top level.
  const sel = state.selection as { node?: PMNodeType };
  if (sel.node && $from.depth === 0) return { depth: 1 };
  return null;
}

export function canMove(state: EditorState, dir: -1 | 1): boolean {
  const { $from } = state.selection;
  const sel = state.selection as { node?: PMNodeType };
  if (sel.node && $from.depth === 0) {
    const index = $from.index(0);
    return dir < 0 ? index > 0 : index < state.doc.childCount - 1;
  }
  const m = movable(state);
  if (!m) return false;
  const index = $from.index(m.depth - 1);
  const parent = $from.node(m.depth - 1);
  return dir < 0 ? index > 0 : index < parent.childCount - 1;
}

/** Swap the current block with the one above (-1) or below (1). One step in the undo history. */
export function moveBlock(editor: Editor, dir: -1 | 1): boolean {
  const { state } = editor;
  if (!canMove(state, dir)) return false;
  const { $from, from, to } = state.selection;
  const sel = state.selection as { node?: PMNodeType };
  let start: number, node: PMNodeType, parent: PMNodeType, index: number;
  if (sel.node && $from.depth === 0) {
    start = from; node = sel.node; parent = state.doc; index = $from.index(0);
  } else {
    const d = movable(state)!.depth;
    start = $from.before(d); node = $from.node(d); parent = $from.node(d - 1); index = $from.index(d - 1);
  }
  const tr = state.tr;
  if (dir < 0) {
    const prev = parent.child(index - 1);
    const prevStart = start - prev.nodeSize;
    tr.delete(start, start + node.nodeSize).insert(prevStart, node);
    const shift = -prev.nodeSize;
    tr.setSelection(sel.node ? (state.selection.constructor as any).create(tr.doc, prevStart) : TextSelection.create(tr.doc, from + shift, to + shift));
  } else {
    const next = parent.child(index + 1);
    const end = start + node.nodeSize;
    tr.delete(end, end + next.nodeSize).insert(start, next);
    const shift = next.nodeSize;
    tr.setSelection(sel.node ? (state.selection.constructor as any).create(tr.doc, start + shift) : TextSelection.create(tr.doc, from + shift, to + shift));
  }
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

// ── "/" commands ──
export interface SlashMatch { from: number; to: number; query: string }

/** "/" typed at the start of a line or after a space, plus what has been typed after it. */
export function slashMatch(state: EditorState): SlashMatch | null {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parent.type.name === "codeBlock") return null;
  if ($from.marks().some((m) => m.type.name === "code")) return null;
  const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 40), $from.parentOffset, undefined, "￼");
  const m = /(?:^|\s)\/([\p{L}\d][\p{L}\d ]{0,30})?$/u.exec(before);
  if (!m) return null;
  const query = m[1] || "";
  if (/ {2}$/.test(query)) return null;
  return { from: $from.pos - query.length - 1, to: $from.pos, query };
}
