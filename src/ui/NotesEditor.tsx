// The note editor: Tiptap with a formatting bar, a link row, table controls, a "/" menu, Move up / down,
// quote cards, collapsible sections, AI actions with a preview card, and autosave.
// It is keyed by the note's id in Notes.tsx, so switching notes unmounts this one, which saves it first.
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Highlight from "@tiptap/extension-highlight";
import { Placeholder } from "@tiptap/extensions";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseNode } from "@tiptap/pm/model";
import { Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { StepMap } from "@tiptap/pm/transform";
import { createDocument, getSchema } from "@tiptap/core";
import type { Note } from "../lib/types";
import { cleanHref, countWords, docToMarkdown, docToText, isEmptyDoc, markdownToDoc, quotesInDoc, titleFromText, type PMNode } from "../lib/notesMarkdown";
import { createAutosave, noteTitle, type SaveStatus } from "../lib/notesAutosave";
import { forgetStored, keepUnsaved, unsavedFor } from "../lib/unsavedNotes";
import { getDoc, getNote, getSettings, listHighlights, saveNote, setNoteTags } from "./notesDeps";
import { Collapsible, CollapsibleContent, CollapsibleSummary, QuoteCard, UnknownBlock, canMove, insertCollapsible, moveBlock, shelve, slashMatch, unshelve, type SlashMatch } from "./notesNodes";
import {
  DRAFT_ACTION, LANGUAGES, NOTE_COMMANDS, ONLY_SELECTION, SELECTION_ACTIONS, aiProblem, articleFor, buildRequest, cardsAsHighlights, fromHighlights, isAbort, parseTitleTags, withoutQuotesFrom,
  type AiContextPart, type NoteAiAction, type NoteAiId,
} from "./notesAi";
import { AiCard, ask, keptAway, useAiOn, type AiRunView } from "./NotesAiUi";
import { toast } from "./toast";
import { Icon } from "./icons";
import { Dictation } from "./Dictation";

// The last save of a note that was just closed, by id. Opening the same note again waits for it, so the editor
// never starts from what was stored before the closing save landed (A, then B, then A again, quickly).
const closing = new Map<string, Promise<void>>();
export function whenSaved(id: string): Promise<void> { return closing.get(id) ?? Promise.resolve(); }

export interface NotesEditorHandle {
  /** Save anything not saved yet. Resolves when it is stored. */
  flush(): Promise<void>;
  /** The note as it is on screen right now. */
  current(): { doc: unknown; text: string; title: string; empty: boolean };
  /** Put blocks (quote cards, paragraphs) in at the cursor, or at the end if the note hasn't been clicked into. With `focus` one can write on from there. */
  insertBlocks(nodes: PMNode[], opts?: { focus?: boolean }): void;
  /** Insert Markdown (an accepted AI result) at the cursor, or replace the selection. One Undo reverses it. */
  insertMarkdown(md: string, opts?: { replaceSelection?: boolean }): void;
  /** The selected text ("" when nothing is selected). */
  selectionText(): string;
}

interface Content { doc: unknown; text: string; quotes: string[]; /** When it was typed. */ at: number }
type Range = { from: number; to: number };

// ── Putting content into the note ──
const BLOCK_PARENTS = new Set(["doc", "collapsibleContent"]);

/**
 * Puts blocks into the note as one step in the undo history. With `replace` and a selection, they replace it
 * (a single paragraph inside one line stays inline). Otherwise they go after the block holding range.to, or
 * replace that block when it is an empty line.
 */
export function placeBlocks(editor: Editor, nodes: PMNode[], range: Range, replace: boolean): boolean {
  if (!nodes.length) return false;
  const { doc } = editor.state;
  const clamp = (n: number) => Math.max(0, Math.min(doc.content.size, n));
  const from = clamp(range.from), to = clamp(range.to);
  let target: number | Range;
  let content: unknown = nodes;
  if (replace && from < to) {
    const $f = doc.resolve(from), $t = doc.resolve(to);
    if (nodes.length === 1 && nodes[0].type === "paragraph" && $f.parent === $t.parent && $f.parent.isTextblock) content = nodes[0].content || [];
    target = { from, to };
  } else {
    const $t = doc.resolve(to);
    let d = 0;
    for (let k = $t.depth; k >= 1; k--) if (BLOCK_PARENTS.has($t.node(k - 1).type.name)) { d = k; break; }
    // A brand-new note is one empty line: replace it rather than leaving it (and its placeholder) above.
    const only = doc.childCount === 1 ? doc.firstChild! : null;
    if (only && only.type.name === "paragraph" && !only.content.size) target = { from: 0, to: doc.content.size };
    else if (!d) {
      // At the end of the note: the empty line there makes room for them.
      const last = to === doc.content.size ? doc.lastChild : null;
      target = last?.type.name === "paragraph" && !last.content.size ? { from: to - last.nodeSize, to } : to;
    }
    else {
      const block = $t.node(d);
      target = block.type.name === "paragraph" && !block.content.size ? { from: $t.before(d), to: $t.after(d) } : $t.after(d);
    }
  }
  return editor.chain().command(({ tr }) => { closeHistory(tr); return true; }).insertContentAt(target, content as never, { updateSelection: true }).scrollIntoView().run();
}

function exactly(state: EditorState, next: ProseNode, start: number, endA: number, endB: number): Transaction | null {
  try {
    const tr = state.tr.replace(start, endA, next.slice(start, endB));
    return tr.doc.eq(next) ? tr : null;
  } catch { return null; }
}
function wholeBlocks(state: EditorState, next: ProseNode): Transaction {
  const old = state.doc, most = Math.min(old.childCount, next.childCount);
  let head = 0, tail = 0, from = 0, after = 0;
  while (head < most && old.child(head).eq(next.child(head))) from += old.child(head++).nodeSize;
  while (tail < most - head && old.child(old.childCount - 1 - tail).eq(next.child(next.childCount - 1 - tail))) after += old.child(old.childCount - 1 - tail++).nodeSize;
  return state.tr.replace(from, old.content.size - after, next.slice(from, next.content.size - after));
}

/**
 * Shows a newer stored version of the open note. Only what differs is replaced, outside the Undo history,
 * and the cursor stays with the words it was among. A cursor at the very end stays at the very end.
 */
function takeIn(editor: Editor, stored: unknown) {
  const { state } = editor;
  const next = createDocument((shelve(stored, state.schema) ?? "") as never, state.schema);
  const start = state.doc.content.findDiffStart(next.content);
  if (start == null) return;
  const old = state.doc.content;
  let { a: endA, b: endB } = old.findDiffEnd(next.content)!;
  const overlap = start - Math.min(endA, endB);
  if (overlap > 0) { endA += overlap; endB += overlap; }
  // Only what differs, so that Undo still takes back one's own words around it. A cut through the cells of a table or
  // a section can be fitted back together wrongly: then whole blocks go in.
  const tr = (exactly(state, next, start, endA, endB) ?? wholeBlocks(state, next))
    .setMeta("addToHistory", false).setMeta("preventUpdate", true).setMeta("preventAutolink", true);
  // Where the cursor was, going by the characters that differ.
  const near = new StepMap([start, endA - start, endB - start]);
  const sel = state.selection;
  if (sel.empty && sel.to >= state.doc.content.size - 1) tr.setSelection(Selection.atEnd(tr.doc));
  else if (sel instanceof TextSelection) {
    // With changes above and below it, the cursor's own line lies inside what was replaced: find it by its words.
    const place = (pos: number) => {
      const $pos = state.doc.resolve(pos), mapped = near.map(pos);
      if (!$pos.parent.content.size) return mapped;
      let best = -1;
      tr.doc.descendants((node, at) => {
        if (!node.eq($pos.parent)) return true;
        const there = at + 1 + $pos.parentOffset;
        if (best < 0 || Math.abs(there - mapped) < Math.abs(best - mapped)) best = there;
        return false;
      });
      return best < 0 ? mapped : best;
    };
    tr.setSelection(TextSelection.between(tr.doc.resolve(place(sel.anchor)), tr.doc.resolve(place(sel.head))));
  }
  editor.view.dispatch(tr);
}

const EXTENSIONS = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    link: { openOnClick: false, autolink: true, defaultProtocol: "https", protocols: ["http", "https", "mailto"] },
  }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Highlight,
  TableKit.configure({ table: { resizable: true, cellMinWidth: 96, lastColumnResizable: false } }),
  QuoteCard,
  Collapsible,
  CollapsibleSummary,
  CollapsibleContent,
  UnknownBlock,
  Placeholder.configure({
    includeChildren: true,
    showOnlyCurrent: false,
    placeholder: ({ node }) => (node.type.name === "collapsibleSummary" ? "Section title" : "Start writing… Your first line becomes the title."),
  }),
];
const schema = () => getSchema(EXTENSIONS);

export function NotesEditor(props: {
  note: Note;
  /** A note that was just made: put the cursor in it. */
  fresh?: boolean;
  onStatus?: (s: SaveStatus) => void;
  onWords?: (n: number) => void;
  handle?: Ref<NotesEditorHandle>;
  /** Shows "Ask this note" in the AI menus. */
  onAsk?: () => void;
  /** Start this AI action as soon as the note is open (e.g. a first draft from highlights). */
  autoAi?: NoteAiId;
  /** The words went into another note, as this one had changed elsewhere. The editor goes on in that one: keep it and pass it that note. */
  onMoved?: (to: Note) => void;
}) {
  const { note } = props;
  // Text from an earlier visit that never reached the database comes back first.
  const [restored] = useState(() => unsavedFor(note.id, note.updatedAt, note.text));
  const latest = useRef<Content>({ ...(restored ?? { doc: note.doc, text: note.text, quotes: note.quotes || [] }), at: restored?.at ?? 0 });
  // Copies kept from then on are this editor's own, so a later save of its words makes them needless.
  const since = useRef(restored?.at ?? Date.now());
  const lastStatus = useRef<SaveStatus>("idle");
  const savingId = useRef(note.id);
  const savedDoc = useRef(note.doc);
  /** The time of the newest version of the note this editor has seen. */
  const savedAt = useRef(note.updatedAt);
  /** A new note gets its row with its first words, not after a pause: a tab closed at once would lose them. */
  const hasRow = useRef(note.updatedAt > 0);
  const name = useRef(note.title);
  const [recoveredId, setRecoveredId] = useState<string | null>(null);
  const closed = useRef(false);
  const cb = useRef(props);
  cb.current = props;
  const aiOn = useAiOn();

  const saver = useMemo(
    () =>
      createAutosave<Content>({
        save: async (c) => {
          const from = savingId.current;
          const result = await saveNote({ id: from, title: noteTitle(c.text, name.current), doc: c.doc, text: c.text, docId: cb.current.note.docId || "", quotes: c.quotes }, { empty: isEmptyDoc(c.doc), expectedDoc: savedDoc.current });
          if (result) { savingId.current = result.id; name.current = result.title; savedAt.current = result.updatedAt; }
          savedDoc.current = c.doc;
          forgetStored(from, c, since.current);
          if (result && result.id !== from) {
            forgetStored(result.id, c, since.current);
            setRecoveredId(result.id);
            if (!closed.current) cb.current.onMoved?.(result);
          }
          return result;
        },
        onStatus: (s) => {
          lastStatus.current = s;
          cb.current.onStatus?.(s);
        },
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // "/" menu state; the editor's key handler reads it through a ref.
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [slash, setSlash] = useState<(SlashMatch & { x: number; y: number; up: boolean }) | null>(null);
  const slashKeys = useRef<((e: KeyboardEvent) => boolean) | null>(null);
  const dismissedAt = useRef(-1);
  const hadFocus = useRef(!!props.fresh);

  const editor = useEditor({
    extensions: EXTENSIONS,
    content: shelve(restored?.doc ?? note.doc, schema()),
    autofocus: props.fresh ? "end" : false,
    editorProps: {
      attributes: { class: "note-prose", role: "textbox", "aria-multiline": "true", "aria-label": "Note" },
      handleKeyDown: (_view, e) => {
        if (slashKeys.current?.(e)) return true;
        return false;
      },
    },
    onUpdate({ editor }) {
      const doc = unshelve(editor.getJSON());
      const text = docToText(doc);
      latest.current = { doc, text, quotes: quotesInDoc(doc), at: Date.now() };
      cb.current.onWords?.(countWords(text));
      saver.change(latest.current);
      if (!hasRow.current && !isEmptyDoc(doc)) { hasRow.current = true; void saver.flush(); }
    },
    onFocus() { hadFocus.current = true; },
    onBlur() { void saver.flush(); },
  }, []);

  useEffect(() => { cb.current.onWords?.(countWords(latest.current.text)); }, []);

  // Never lose a draft: save when the tab is hidden, when the page goes away and when this note closes.
  // A save that is still running or has failed also leaves a copy in localStorage, which is synchronous and
  // so survives the tab closing; it is offered back the next time this note opens.
  useEffect(() => {
    closed.current = false;
    if (restored) { saver.change(latest.current); toast("Restored text that hadn’t been saved yet.", true); }
    const save = () => { void saver.flush(); };
    const onVisible = () => { if (document.visibilityState === "hidden") save(); };
    const keep = (c: Content) => keepUnsaved(savingId.current, { ...c, docId: cb.current.note.docId });
    const onHide = () => { save(); if (saver.busy()) keep(latest.current); };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!saver.busy() || (lastStatus.current !== "error" && lastStatus.current !== "failed")) return;
      keep(latest.current);
      e.preventDefault(); // the browser asks "Leave site?": the last changes are not stored yet
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      closed.current = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("beforeunload", onLeave);
      const id = savingId.current;
      const last = saver.flush().then(() => {
        const left = saver.unsaved();
        if (left === undefined) return;
        toast(keep(left)
          ? "The last changes to that note couldn’t be saved. A copy is kept in this browser and comes back when you open the note."
          : "The last changes to that note couldn’t be saved.", true);
      }).finally(() => { if (closing.get(id) === last) closing.delete(id); });
      closing.set(id, last);
    };
  }, [saver]); // eslint-disable-line react-hooks/exhaustive-deps

  // Watch for "/" being typed.
  useEffect(() => {
    if (!editor) return;
    const check = () => {
      const m = slashMatch(editor.state);
      if (!m || dismissedAt.current === m.from) { if (!m) dismissedAt.current = -1; setSlash(null); return; }
      let x = 12, y = 80, up = false;
      try {
        const c = editor.view.coordsAtPos(m.from);
        const h = window.visualViewport?.height || window.innerHeight;
        up = c.bottom > h * 0.55;
        x = c.left;
        y = up ? c.top : c.bottom;
      } catch { /* no layout (tests) */ }
      setSlash({ ...m, x, y, up });
    };
    const hide = () => setSlash(null);
    editor.on("update", check);
    editor.on("selectionUpdate", check);
    editor.on("blur", hide);
    return () => { editor.off("update", check); editor.off("selectionUpdate", check); editor.off("blur", hide); };
  }, [editor]);

  // ── AI runs ──
  const [run, setRun] = useState<(AiRunView & { action: NoteAiAction; prompt: string; context: AiContextPart[] }) | null>(null);
  const [undo, setUndo] = useState<{ doc: unknown; tags?: string[] } | null>(null);
  const range = useRef<Range | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const seq = useRef(0);

  // Keep the stored range pointing at the same text while the note changes under it.
  useEffect(() => {
    if (!editor) return;
    const map = ({ transaction }: { transaction: { docChanged: boolean; mapping: { map: (p: number, assoc?: number) => number } } }) => {
      if (range.current && transaction.docChanged) range.current = { from: transaction.mapping.map(range.current.from, 1), to: transaction.mapping.map(range.current.to, -1) };
    };
    editor.on("transaction", map as never);
    return () => { editor.off("transaction", map as never); };
  }, [editor]);
  useEffect(() => () => ctrl.current?.abort(), []);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 10_000);
    return () => clearTimeout(t);
  }, [undo]);

  // Written in from elsewhere (another tab or device) while nothing is being typed here: show it, and go on in the
  // same note. With something unsaved, or an AI answer still to be placed, the two versions stay two notes.
  useEffect(() => {
    if (!editor || run || note.updatedAt <= savedAt.current || saver.busy() || savingId.current !== note.id || editor.view.composing) return;
    savedAt.current = note.updatedAt;
    savedDoc.current = note.doc;
    name.current = note.title;
    if (JSON.stringify(note.doc) === JSON.stringify(latest.current.doc)) return;
    takeIn(editor, note.doc);
    latest.current = { doc: note.doc, text: note.text, quotes: note.quotes || [], at: 0 };
    cb.current.onWords?.(countWords(note.text));
  }, [editor, note, run, saver]);

  const where = useCallback((): Range => {
    if (!editor) return { from: 0, to: 0 };
    if (!hadFocus.current) { const end = editor.state.doc.content.size; return { from: end, to: end }; }
    const { from, to } = editor.state.selection;
    return { from, to };
  }, [editor]);

  async function execute(base: { action: NoteAiAction; prompt: string; context: AiContextPart[]; canReplace: boolean; label: string }, opts: { model?: "quick" | "deeper"; engine?: "openai" } = {}) {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    const key = ++seq.current;
    const view = { ...base, status: "streaming" as const, text: "", model: opts.model, replaceFirst: base.canReplace && !["explain", "summarise-sel"].includes(base.action.id), titleTags: null };
    setRun(view);
    const mine = () => ctrl.current === c && seq.current === key;
    try {
      const res = await ask({ task: "note-action", prompt: base.prompt, context: base.context, model: opts.model, engine: opts.engine, signal: c.signal }, (soFar) => { if (mine()) setRun((r) => (r ? { ...r, text: soFar } : r)); });
      if (!mine()) return;
      const text = (res.text || "").trim();
      if (!text) { setRun((r) => (r ? { ...r, status: "error", text: "", problem: { message: "The AI sent back nothing. Try again.", retry: true, useOpenAi: false } } : r)); return; }
      setRun((r) => (r ? { ...r, status: "done", text, modelName: res.modelName, titleTags: base.action.id === "title-tags" ? parseTitleTags(text) : null } : r));
    } catch (e) {
      if (!mine()) return;
      if (isAbort(e)) setRun((r) => (r ? { ...r, status: "stopped" } : r));
      else setRun((r) => (r ? { ...r, status: "error", problem: aiProblem(e) } : r));
    }
  }

  async function startAi(action: NoteAiAction, opts: { language?: string } = {}) {
    if (!editor) return;
    setUndo(null);
    const sel = editor.state.selection;
    const selection = action.on === "selection" && !sel.empty ? editor.state.doc.textBetween(sel.from, sel.to, "\n") : "";
    range.current = action.on === "selection" ? { from: sel.from, to: sel.to } : action.id === "draft" ? { from: editor.state.doc.content.size, to: editor.state.doc.content.size } : (() => { const w = where(); return { from: w.to, to: w.to }; })();
    const written = editor.getJSON();
    const label = action.id === "translate" ? `Translate into ${opts.language || "English"}` : SELECTION_ACTIONS.slice(0, 4).includes(action) ? `Improve: ${action.label.toLowerCase()}` : action.label;
    const canReplace = action.on === "selection" && !sel.empty;
    const fail = (message: string) => setRun({ action, prompt: "", context: [], label, status: "error", text: "", canReplace: false, replaceFirst: false, problem: { message, retry: false, useOpenAi: false } });
    try {
      const away = await keptAway();
      if (note.docId && away.has(note.docId)) return fail(away.get(note.docId)!);
      const docJson = withoutQuotesFrom(written, away), md = docToMarkdown(docJson), share = (await getSettings()).ai.share;
      const d = note.docId && action.on === "note" ? await getDoc(note.docId) : undefined, article = articleFor(share, d);
      let highlights: { text: string; note?: string; title?: string }[] | undefined;
      if (action.needs === "highlights") {
        if (action.id === "outline" && note.docId) highlights = fromHighlights(await listHighlights(note.docId), d?.title);
        if (!highlights?.length) highlights = cardsAsHighlights(docJson);
      }
      const built = buildRequest(action, { selection, note: { title: titleFromText(docToText(docJson)), markdown: md }, article, noArticle: d?.text.trim() && share === "passage" ? ONLY_SELECTION : "", highlights, language: opts.language });
      await execute({ action, label, canReplace, ...built });
    } catch (e) {
      fail(e instanceof Error && e.message ? e.message : "That didn’t work. Try again.");
    }
  }

  function discard() {
    ctrl.current?.abort();
    ctrl.current = null;
    setRun(null);
    editor?.commands.focus(undefined, { scrollIntoView: false });
  }

  async function accept(replace: boolean) {
    if (!editor || !run || !run.text.trim()) return;
    ctrl.current?.abort();
    ctrl.current = null;
    const r = range.current || where();
    if (run.titleTags) {
      await applyTitleTags(run.titleTags);
      setRun(null);
      return;
    }
    let ok: boolean;
    const nodes = markdownToDoc(run.text).content || [];
    if (replace && r.from < r.to) ok = placeBlocks(editor, nodes, r, true);
    else ok = placeBlocks(editor, nodes, { from: r.to, to: r.to }, false);
    setRun(null);
    if (ok) setUndo({ doc: editor.state.doc });
    else toast("That couldn’t be added to the note.", true);
  }

  async function applyTitleTags(tt: { title: string; tags: string[] }) {
    if (!editor) return;
    let changedDoc = false;
    if (tt.title) {
      const first = editor.state.doc.firstChild;
      if (first?.type.name === "heading") {
        editor.chain().command(({ tr, state }) => { closeHistory(tr); tr.replaceWith(1, 1 + first.content.size, state.schema.text(tt.title)); return true; }).run();
      } else {
        editor.chain().command(({ tr }) => { closeHistory(tr); return true; }).insertContentAt(0, { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: tt.title }] }).run();
      }
      changedDoc = true;
    }
    let oldTags: string[] | undefined;
    if (tt.tags.length) {
      try {
        await saver.flush();
        const stored = await getNote(note.id);
        if (!stored) toast("Write something first, then add tags.");
        else {
          oldTags = stored.tags;
          await setNoteTags(note.id, [...stored.tags, ...tt.tags.filter((t) => !stored.tags.includes(t))]);
        }
      } catch {
        toast("The tags couldn’t be added. Try again.", true);
      }
    }
    if (changedDoc || oldTags) setUndo({ doc: changedDoc ? editor.state.doc : null, tags: oldTags });
  }

  async function undoAi() {
    const u = undo;
    setUndo(null);
    if (!editor || !u) return;
    if (u.doc) {
      if (editor.state.doc === u.doc) editor.commands.undo();
      else toast("The note has changed since. Use the Undo button in the bar.");
    }
    if (u.tags) { try { await setNoteTags(note.id, u.tags); } catch { toast("The tags couldn’t be put back.", true); } }
  }

  // Start an AI action on open (e.g. "Make a note from these" with a first draft).
  const autoRan = useRef(false);
  useEffect(() => {
    if (!editor || !props.autoAi || autoRan.current || !aiOn) return;
    autoRan.current = true;
    const action = props.autoAi === "draft" ? DRAFT_ACTION : [...NOTE_COMMANDS, ...SELECTION_ACTIONS].find((a) => a.id === props.autoAi);
    if (action) void startAi(action);
  }, [editor, props.autoAi, aiOn]); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(props.handle, () => ({
    flush: () => saver.flush(),
    current: () => {
      const { doc, text } = latest.current;
      return { doc, text, title: titleFromText(text), empty: isEmptyDoc(doc) };
    },
    insertBlocks: (nodes, opts) => {
      if (!editor) return;
      placeBlocks(editor, nodes, where(), false);
      if (!opts?.focus) return;
      // At once, not through Tiptap's focus command: that one waits for the next frame, and keys pressed
      // meanwhile would work the page's one-letter commands, or on a phone land at the start of the note.
      if (!nodes.length) editor.commands.setTextSelection(editor.state.doc.content.size);
      editor.view.focus();
    },
    insertMarkdown: (md, opts) => {
      if (!editor) return;
      const nodes = markdownToDoc(md).content || [];
      const r = opts?.replaceSelection ? editor.state.selection : where();
      placeBlocks(editor, nodes, { from: r.from, to: r.to }, !!opts?.replaceSelection);
    },
    selectionText: () => { if (!editor) return ""; const { from, to } = editor.state.selection; return editor.state.doc.textBetween(from, to, "\n"); },
  }), [saver, editor, where]);

  if (!editor) return <div className="note-editor"><div className="note-scroll" aria-busy="true" /></div>;

  // "/" menu items
  const write: SlashItem[] = [
    { id: "h1", label: "Heading 1", icon: "H1", keywords: "title big", run: () => editor.chain().focus().setHeading({ level: 1 }).run() },
    { id: "h2", label: "Heading 2", icon: "H2", keywords: "subtitle", run: () => editor.chain().focus().setHeading({ level: 2 }).run() },
    { id: "h3", label: "Heading 3", icon: "H3", keywords: "small", run: () => editor.chain().focus().setHeading({ level: 3 }).run() },
    { id: "text", label: "Text", icon: "¶", keywords: "paragraph plain", run: () => editor.chain().focus().setParagraph().run() },
    { id: "bullet", label: "Bullet list", icon: "list-bullet", keywords: "unordered", run: () => editor.chain().focus().toggleBulletList().run() },
    { id: "number", label: "Numbered list", icon: "list-number", keywords: "ordered", run: () => editor.chain().focus().toggleOrderedList().run() },
    { id: "check", label: "Check list", icon: "list-check", keywords: "todo task", run: () => editor.chain().focus().toggleTaskList().run() },
    { id: "table", label: "Table", icon: "table", keywords: "grid", run: () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { id: "quote", label: "Quote", icon: "quote", keywords: "blockquote", run: () => editor.chain().focus().toggleBlockquote().run() },
    { id: "code", label: "Code block", icon: "code-block", keywords: "pre", run: () => editor.chain().focus().toggleCodeBlock().run() },
    { id: "divider", label: "Divider", icon: "divider", keywords: "line rule hr", run: () => editor.chain().focus().setHorizontalRule().run() },
    { id: "fold", label: "Collapsible section", icon: "fold", keywords: "toggle fold details", run: () => insertCollapsible(editor) },
  ];
  const aiItems: SlashItem[] = aiOn
    ? [
        ...NOTE_COMMANDS.filter((a) => a.needs !== "article" || note.docId).map((a) => ({ id: a.id, label: a.label, icon: "sparkles", keywords: `ai ${a.keywords || ""}`, run: () => void startAi(a) })),
        ...(props.onAsk ? [{ id: "ask", label: "Ask this note", icon: "sparkles", keywords: "ai chat question", run: () => props.onAsk?.() }] : []),
      ]
    : [];

  return (
    <div className="note-editor">
      {recoveredId && <p className="warn-note" role="status">This note changed in another tab or on another device. Your edits are saved in a separate recovered note.{recoveredId === note.id ? null : <> <a href={`#/notes/${encodeURIComponent(recoveredId)}`}>Open recovered note</a></>}</p>}
      <Toolbar voice={<Tool label="Voice dictation" icon="mic" active={voiceOpen} disabled={voiceBusy} onClick={() => setVoiceOpen(v => !v)} />}
        editor={editor} ai={aiOn} hasArticle={!!note.docId} onAi={(a, lang) => void startAi(a, { language: lang })} onAsk={props.onAsk} />
      {voiceOpen && <Dictation onBusy={setVoiceBusy} noteId={note.id} onInsert={async (text) => {
        if (editor.isDestroyed) throw new Error("This note closed. Recover the transcript from saved recordings.");
        const nodes: PMNode[] = text.split(/\n+/).map((line) => ({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] }));
        if (!placeBlocks(editor, nodes, where(), false)) throw new Error("The transcript couldn't be inserted. It is kept in saved recordings.");
        await saver.flush();
        if (saver.busy()) throw new Error("The transcript is waiting to save. A separate copy is kept in saved recordings.");
      }} />}
      <div className="note-scroll" onClick={(e) => { if (e.target === e.currentTarget) editor.chain().focus("end").run(); }}>
        <EditorContent editor={editor} />
      </div>
      {slash ? (
        <SlashMenu
          match={slash}
          groups={[{ name: "Write", items: write }, ...(aiItems.length ? [{ name: "AI", items: aiItems }] : [])]}
          keys={slashKeys}
          onPick={(item) => {
            setSlash(null);
            editor.chain().focus().deleteRange({ from: slash.from, to: slash.to }).run();
            item.run();
          }}
          onClose={() => { dismissedAt.current = slash.from; setSlash(null); }}
        />
      ) : null}
      {run ? (
        <AiCard
          run={run}
          onInsert={() => void accept(false)}
          onReplace={() => void accept(true)}
          onDiscard={discard}
          onStop={() => ctrl.current?.abort()}
          onDeeper={() => void execute(run, { model: "deeper" })}
          onRetry={(engine) => void execute(run, { model: run.model, engine })}
        />
      ) : null}
      {undo && !run ? (
        <div className="note-ai-done" role="status">
          <span>Added to the note</span>
          <button className="btn sm" type="button" onClick={() => void undoAi()}>Undo</button>
          <button className="btn ghost sm" type="button" aria-label="Dismiss" onClick={() => setUndo(null)}><Icon name="x" /></button>
        </div>
      ) : null}
    </div>
  );
}

// ── "/" menu ──
interface SlashItem { id: string; label: string; icon: string; keywords?: string; run: () => void }

export function filterSlash(items: SlashItem[], query: string): SlashItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter((it) => { const hay = `${it.label} ${it.keywords || ""}`.toLowerCase(); return words.every((w) => hay.includes(w)); });
}

function SlashMenu(props: {
  match: SlashMatch & { x: number; y: number; up: boolean };
  groups: { name: string; items: SlashItem[] }[];
  keys: React.MutableRefObject<((e: KeyboardEvent) => boolean) | null>;
  onPick: (item: SlashItem) => void;
  onClose: () => void;
}) {
  const groups = props.groups.map((g) => ({ ...g, items: filterSlash(g.items, props.match.query) })).filter((g) => g.items.length);
  const flat = groups.flatMap((g) => g.items);
  const [index, setIndex] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { setIndex(0); }, [props.match.query]);
  const cur = Math.min(index, Math.max(0, flat.length - 1));
  useEffect(() => { box.current?.querySelector(`[data-i="${cur}"]`)?.scrollIntoView?.({ block: "nearest" }); }, [cur]);

  props.keys.current = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") { setIndex((cur + 1) % Math.max(1, flat.length)); return true; }
    if (e.key === "ArrowUp") { setIndex((cur - 1 + flat.length) % Math.max(1, flat.length)); return true; }
    if ((e.key === "Enter" || e.key === "Tab") && flat.length) { props.onPick(flat[cur]); return true; }
    if (e.key === "Escape") { props.onClose(); return true; }
    return false;
  };
  useEffect(() => () => { props.keys.current = null; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!flat.length) return null;
  const vw = typeof window !== "undefined" ? window.innerWidth : 400;
  const width = Math.min(300, vw - 16);
  const left = Math.max(8, Math.min(props.match.x, vw - width - 8));
  const style: React.CSSProperties = props.match.up ? { left, width, top: props.match.y - 6, transform: "translateY(-100%)" } : { left, width, top: props.match.y + 6 };
  let i = -1;
  return (
    <div className="note-slash" role="listbox" aria-label="Insert" ref={box} style={style} onMouseDown={(e) => e.preventDefault()}>
      {groups.map((g) => (
        <div key={g.name} role="group" aria-label={g.name}>
          <div className="note-slash-group" aria-hidden="true">{g.name}</div>
          {g.items.map((it) => {
            i++;
            const at = i;
            return (
              <button key={it.id} type="button" role="option" data-i={at} aria-selected={at === cur} className="note-slash-item" onMouseEnter={() => setIndex(at)} onClick={() => props.onPick(it)}>
                <span className="note-slash-ic" aria-hidden="true">{/^[a-z-]+$/.test(it.icon) ? <Icon name={it.icon} /> : it.icon}</span>
                {it.label}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// ── Formatting bar ──
function Tool(props: { label: string; icon?: string; active?: boolean; disabled?: boolean; onClick: () => void; children?: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      className={`note-tool${props.className ? " " + props.className : ""}`}
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.active === undefined ? undefined : props.active}
      disabled={props.disabled}
      // Keep the cursor (and the phone's keyboard) where it is.
      onMouseDown={(e) => e.preventDefault()}
      onClick={props.onClick}
    >
      {props.icon ? <Icon name={props.icon} /> : props.children}
    </button>
  );
}

function Toolbar({ editor, ai, hasArticle, onAi, onAsk, voice }: { voice: ReactNode; editor: Editor; ai: boolean; hasArticle: boolean; onAi: (a: NoteAiAction, lang?: string) => void; onAsk?: () => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      block: e.isActive("heading", { level: 1 }) ? "1" : e.isActive("heading", { level: 2 }) ? "2" : e.isActive("heading", { level: 3 }) ? "3" : "p",
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      highlight: e.isActive("highlight"),
      code: e.isActive("code"),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      task: e.isActive("taskList"),
      quote: e.isActive("blockquote"),
      codeBlock: e.isActive("codeBlock"),
      link: e.isActive("link"),
      href: (e.getAttributes("link").href as string) || "",
      table: e.isActive("table"),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      up: canMove(e.state, -1),
      down: canMove(e.state, 1),
      selected: !e.state.selection.empty && !!e.state.doc.textBetween(e.state.selection.from, e.state.selection.to, " ").trim(),
    }),
  });
  const [linking, setLinking] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [lang, setLang] = useState("English");
  const run = () => editor.chain().focus();
  useEffect(() => { if (!ai) setAiOpen(false); }, [ai]);

  function slashHere() {
    const { $from } = editor.state.selection;
    const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 1), $from.parentOffset);
    run().insertContent(before && !/\s/.test(before) ? " /" : "/").run();
  }

  return (
    <div className="note-bars">
      <div className="note-tools" role="toolbar" aria-label="Formatting">
        {voice}
        <Tool label="Undo" icon="undo" disabled={!s.canUndo} onClick={() => run().undo().run()} />
        <Tool label="Redo" icon="redo" disabled={!s.canRedo} onClick={() => run().redo().run()} />
        {ai ? <Tool label="AI" icon="sparkles" className="note-tool-ai" active={aiOpen} onClick={() => { setLinking(false); setAiOpen((v) => !v); }} /> : null}
        <span className="note-sep" aria-hidden="true" />
        <select
          className="note-style"
          aria-label="Text style"
          value={s.block}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "p") run().setParagraph().run();
            else run().setHeading({ level: Number(v) as 1 | 2 | 3 }).run();
          }}
        >
          <option value="p">Text</option>
          <option value="1">Heading 1</option>
          <option value="2">Heading 2</option>
          <option value="3">Heading 3</option>
        </select>
        <span className="note-sep" aria-hidden="true" />
        <Tool label="Bold" active={s.bold} onClick={() => run().toggleBold().run()}><b>B</b></Tool>
        <Tool label="Italic" active={s.italic} onClick={() => run().toggleItalic().run()}><i>I</i></Tool>
        <Tool label="Underline" active={s.underline} onClick={() => run().toggleUnderline().run()}><u>U</u></Tool>
        <Tool label="Strikethrough" active={s.strike} onClick={() => run().toggleStrike().run()}><s>S</s></Tool>
        <Tool label="Highlight" icon="marker" active={s.highlight} onClick={() => run().toggleHighlight().run()} />
        <span className="note-sep" aria-hidden="true" />
        <Tool label="Bullet list" icon="list-bullet" active={s.bullet} onClick={() => run().toggleBulletList().run()} />
        <Tool label="Numbered list" icon="list-number" active={s.ordered} onClick={() => run().toggleOrderedList().run()} />
        <Tool label="Check list" icon="list-check" active={s.task} onClick={() => run().toggleTaskList().run()} />
        <span className="note-sep" aria-hidden="true" />
        <Tool label="Link" icon="link" active={s.link || linking} onClick={() => { setAiOpen(false); setLinking((v) => !v); }} />
        <Tool label="Insert table" icon="table" disabled={s.table} onClick={() => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
        <Tool label="Quote" icon="quote" active={s.quote} onClick={() => run().toggleBlockquote().run()} />
        <Tool label="Inline code" icon="code" active={s.code} onClick={() => run().toggleCode().run()} />
        <Tool label="Code block" icon="code-block" active={s.codeBlock} onClick={() => run().toggleCodeBlock().run()} />
        <Tool label="Divider" icon="divider" onClick={() => run().setHorizontalRule().run()} />
        <Tool label="Collapsible section" icon="fold" onClick={() => insertCollapsible(editor)} />
        <Tool label="Insert… (/)" icon="slash" onClick={slashHere} />
        <span className="note-sep" aria-hidden="true" />
        <Tool label="Move up" icon="move-up" disabled={!s.up} onClick={() => moveBlock(editor, -1)} />
        <Tool label="Move down" icon="move-down" disabled={!s.down} onClick={() => moveBlock(editor, 1)} />
      </div>

      {linking ? <LinkRow key={s.href} editor={editor} href={s.href} onDone={() => setLinking(false)} /> : null}

      {aiOpen && ai && !linking ? (
        <div className="note-sub note-ai-row" role="toolbar" aria-label="AI">
          {s.selected ? (
            <>
              <span className="note-sub-label">Improve</span>
              {SELECTION_ACTIONS.slice(0, 4).map((a) => <SubBtn key={a.id} onClick={() => { setAiOpen(false); onAi(a); }}>{a.label}</SubBtn>)}
              <span className="note-sep" aria-hidden="true" />
              {SELECTION_ACTIONS.slice(4).filter((a) => a.id !== "translate").map((a) => <SubBtn key={a.id} onClick={() => { setAiOpen(false); onAi(a); }}>{a.label}</SubBtn>)}
              <span className="note-ai-translate">
                <SubBtn onClick={() => { setAiOpen(false); onAi(SELECTION_ACTIONS.find((a) => a.id === "translate")!, lang); }}>Translate into</SubBtn>
                <select aria-label="Language" value={lang} onChange={(e) => setLang(e.target.value)}>
                  {LANGUAGES.map((l) => <option key={l}>{l}</option>)}
                </select>
              </span>
            </>
          ) : (
            <>
              <span className="note-sub-label">AI</span>
              {NOTE_COMMANDS.filter((a) => a.needs !== "article" || hasArticle).map((a) => <SubBtn key={a.id} onClick={() => { setAiOpen(false); onAi(a); }}>{a.label}</SubBtn>)}
              {onAsk ? <SubBtn onClick={() => { setAiOpen(false); onAsk(); }}>Ask this note</SubBtn> : null}
              <span className="note-ai-tip">Select text to improve, fix, explain or translate it.</span>
            </>
          )}
        </div>
      ) : null}

      {s.table && !linking && !aiOpen ? (
        <div className="note-sub" role="toolbar" aria-label="Table">
          <span className="note-sub-label">Table</span>
          <SubBtn onClick={() => run().addRowBefore().run()}>Row above</SubBtn>
          <SubBtn onClick={() => run().addRowAfter().run()}>Row below</SubBtn>
          <SubBtn onClick={() => run().addColumnBefore().run()}>Column left</SubBtn>
          <SubBtn onClick={() => run().addColumnAfter().run()}>Column right</SubBtn>
          <SubBtn onClick={() => run().toggleHeaderRow().run()}>Header row</SubBtn>
          <SubBtn onClick={() => run().deleteRow().run()}>Delete row</SubBtn>
          <SubBtn onClick={() => run().deleteColumn().run()}>Delete column</SubBtn>
          <SubBtn danger onClick={() => run().deleteTable().run()}>Delete table</SubBtn>
        </div>
      ) : null}
    </div>
  );
}

function SubBtn(props: { onClick: () => void; danger?: boolean; children: ReactNode }) {
  return (
    <button type="button" className={`chip${props.danger ? " danger" : ""}`} onMouseDown={(e) => e.preventDefault()} onClick={props.onClick}>
      {props.children}
    </button>
  );
}

/** Add, change or remove the link at the cursor. Sits under the bar instead of floating over the text. */
function LinkRow({ editor, href, onDone }: { editor: Editor; href: string; onDone: () => void }) {
  const [value, setValue] = useState(href);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);

  function apply() {
    const next = cleanHref(value);
    if (!value.trim()) return remove();
    if (!next) { setError("Use a web address (https://…) or an email address."); return; }
    const chain = editor.chain().focus();
    if (editor.state.selection.empty && !editor.isActive("link")) {
      // Nothing selected: put the address itself in the note, as a link.
      chain.insertContent({ type: "text", text: value.trim(), marks: [{ type: "link", attrs: { href: next } }] }).run();
    } else {
      chain.extendMarkRange("link").setLink({ href: next }).run();
    }
    onDone();
  }
  function remove() {
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    onDone();
  }

  return (
    <form className="note-sub note-link" aria-label="Link" noValidate onSubmit={(e) => { e.preventDefault(); apply(); }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); editor.chain().focus().run(); onDone(); } }}>
      <input ref={input} type="text" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="Paste or type a link"
        aria-label="Link address" aria-invalid={error ? true : undefined} value={value} onChange={(e) => { setValue(e.target.value); setError(""); }} />
      <button className="btn primary sm" type="submit">{href ? "Update" : "Add link"}</button>
      {href ? <a className="btn sm" href={cleanHref(href) || undefined} target="_blank" rel="noopener noreferrer"><Icon name="external" />Open</a> : null}
      {href ? <button className="btn sm" type="button" onClick={remove}>Remove</button> : null}
      <button className="btn ghost sm" type="button" aria-label="Close" onClick={() => { editor.chain().focus().run(); onDone(); }}><Icon name="x" /></button>
      {error ? <p className="note-link-err" role="alert">{error}</p> : null}
    </form>
  );
}
