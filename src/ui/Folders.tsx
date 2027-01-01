// Folders ("projects") in the library: the sidebar's tree, folder tiles, the folder menu, and the dialogs
// for naming, moving and picking folders. Folders nest to any depth; an item is in at most one.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type FormEvent, type ReactNode } from "react";
import type { Folder } from "../lib/types";
import { buildTree, checkFolderName, countItems, flatten, NO_FOLDER, pathLabel, pathTo, subtree, type FolderTree } from "../lib/folders";
import { createFolder, listFolders, moveDocs, moveFolder, removeFolder, renameFolder, useLive } from "./deps";
import { Icon } from "./icons";
import { toast } from "./toast";
import { messageFor } from "./errors";
import { hrefFor, navigate } from "./router";
import { prefs, KEYS } from "./prefs";
import { backToOpener, focusMenu, menuKeyDown, trapTab } from "./focusTrap";

/** "Not in a folder", as a library view (?folder=unfiled). */
export const UNFILED = "unfiled";
/** What a dragged item carries. */
export const DRAG_TYPE = "application/x-reader-docs";

export function useFolders(): { ready: boolean; folders: Folder[]; tree: FolderTree } {
  const v = useLive<Folder[] | null>(async () => {
    try { return (await listFolders()) || []; } catch { return []; }
  }, [], null);
  const tree = useMemo(() => buildTree(v || []), [v]);
  return { ready: v !== null, folders: v || [], tree };
}

export const folderHref = (id: string) => (id ? hrefFor.library({ folder: id }) : hrefFor.library());
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

// ── Dialogs ───────────────────────────────────────────────────────────
export function Dialog({ title, onClose, children, foot, onSubmit }: {
  title: string; onClose: () => void; children: ReactNode; foot: ReactNode; onSubmit?: (e: FormEvent) => void;
}) {
  const box = useRef<HTMLFormElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => { // once per dialog: a parent re-render must not move focus again

    const before = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>("input, [aria-pressed='true'], button:not([disabled])");
    first?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close.current(); } else trapTab(box.current, e); };
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); before?.focus?.(); };
  }, []);
  return (
    <div className="dlg-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form ref={box} className="dlg" role="dialog" aria-modal="true" aria-label={title}
        onSubmit={(e) => { e.preventDefault(); onSubmit?.(e); }}>
        <h2>{title}</h2>
        <div className="dlg-body">{children}</div>
        <div className="dlg-foot">{foot}</div>
      </form>
    </div>
  );
}

export function NameDialog({ title, initial = "", confirm, onSubmit, onClose }: {
  title: string; initial?: string; confirm: string; onSubmit: (name: string) => Promise<void>; onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false); // set at once, so a double Enter can't submit twice before the button disables
  async function go() {
    if (working.current) return;
    const r = checkFolderName(name);
    if ("error" in r) return setError(r.error);
    working.current = true;
    setBusy(true);
    try { await onSubmit(r.name); onClose(); } catch (e) { setError(messageFor(e)); setBusy(false); } finally { working.current = false; }
  }
  return (
    <Dialog title={title} onClose={onClose} onSubmit={go} foot={<>
      <button className="btn ghost" type="button" onClick={onClose}>Cancel</button>
      <button className="btn primary" type="submit" disabled={busy}>{confirm}</button>
    </>}>
      <label className="field">Name
        <input value={name} onChange={(e) => { setName(e.target.value); setError(""); }} placeholder="e.g. Psychology" maxLength={120} aria-invalid={!!error} />
      </label>
      {error && <p className="dlg-err" role="alert">{error}</p>}
    </Dialog>
  );
}

/** Choose a folder (or none). Folders can be made right here, inside the one that's chosen. */
export function FolderPicker({ folders, title, confirm, noneLabel, initial, disabled, onPick, onClose }: {
  folders: Folder[]; title: string; confirm: string; noneLabel: string; initial: string;
  disabled?: Set<string>; onPick: (id: string) => Promise<void> | void; onClose: () => void;
}) {
  const [made, setMade] = useState<Folder[]>([]);
  const tree = useMemo(() => buildTree([...folders, ...made.filter((m) => !folders.some((f) => f.id === m.id))]), [folders, made]);
  const [sel, setSel] = useState(initial && tree.byId.has(initial) ? initial : NO_FOLDER);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false); // one create/pick at a time, even with a double Enter
  const rows = flatten(tree);

  async function make() {
    if (working.current) return;
    const r = checkFolderName(name);
    if ("error" in r) return setError(r.error);
    working.current = true;
    setBusy(true);
    try {
      const f = await createFolder(r.name, sel);
      setMade((m) => [...m, f]);
      setSel(f.id); setNaming(false); setName(""); setError("");
    } catch (e) { setError(messageFor(e)); } finally { working.current = false; setBusy(false); }
  }
  async function go() {
    if (working.current) return;
    if (naming) return make();
    working.current = true;
    setBusy(true);
    try { await onPick(sel); onClose(); } catch (e) { setError(messageFor(e)); setBusy(false); } finally { working.current = false; }
  }
  const where = sel ? `“${tree.byId.get(sel)?.name}”` : "";
  return (
    <Dialog title={title} onClose={onClose} onSubmit={go} foot={<>
      <button className="btn ghost" type="button" onClick={onClose}>Cancel</button>
      <button className="btn primary" type="submit" disabled={busy || naming || disabled?.has(sel)}>{confirm}</button>
    </>}>
      <div className="plist" role="group" aria-label="Folders">
        <button type="button" className="prow" aria-pressed={sel === NO_FOLDER} onClick={() => setSel(NO_FOLDER)}>
          <Icon name="inbox" /><span>{noneLabel}</span>
        </button>
        {rows.map(({ folder, depth }) => (
          <button key={folder.id} type="button" className="prow" style={{ "--d": depth } as CSSProperties}
            aria-pressed={sel === folder.id} disabled={disabled?.has(folder.id)} onClick={() => setSel(folder.id)}>
            <Icon name="folder" /><span>{folder.name}</span>
          </button>
        ))}
        {!rows.length && <p className="muted small pempty">No folders yet. Make one below.</p>}
      </div>
      {naming ? (
        <div className="pnew">
          <input value={name} onChange={(e) => { setName(e.target.value); setError(""); }} placeholder={sel ? `New folder inside ${where}` : "New folder name"}
            aria-label="New folder name" autoFocus maxLength={120}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); make(); } }} />
          <button className="btn sm primary" type="button" disabled={busy} onClick={make}>Create</button>
          <button className="btn sm ghost" type="button" onClick={() => { setNaming(false); setError(""); }}>Cancel</button>
        </div>
      ) : (
        <button className="btn sm ghost pnew-btn" type="button" onClick={() => setNaming(true)} disabled={disabled?.has(sel)}>
          <Icon name="folder-plus" />{sel ? `New folder inside ${where}` : "New folder"}
        </button>
      )}
      {error && <p className="dlg-err" role="alert">{error}</p>}
    </Dialog>
  );
}

// ── Folder actions (shared by the side tree, the folder header and tiles) ──
export type FolderDialog =
  | { kind: "new"; parentId: string }
  | { kind: "rename"; folder: Folder }
  | { kind: "move-folder"; folder: Folder }
  | { kind: "move-docs"; ids: string[]; from: string; done?: () => void };

export type FolderAction = "new" | "rename" | "move" | "delete";

/** The dialog for whatever folder action is under way. */
export function FolderDialogs({ dialog, folders, tree, onClose, onCreated }: {
  dialog: FolderDialog | null; folders: Folder[]; tree: FolderTree; onClose: () => void; onCreated?: (f: Folder) => void;
}) {
  if (!dialog) return null;
  if (dialog.kind === "new") {
    const parent = dialog.parentId ? tree.byId.get(dialog.parentId)?.name : "";
    return <NameDialog title={parent ? `New folder inside “${parent}”` : "New folder"} confirm="Create" onClose={onClose}
      onSubmit={async (name) => { const f = await createFolder(name, dialog.parentId); toast(`Made “${f.name}”`); onCreated?.(f); }} />;
  }
  if (dialog.kind === "rename") {
    return <NameDialog title="Rename folder" initial={dialog.folder.name} confirm="Rename" onClose={onClose}
      onSubmit={async (name) => { if (name !== dialog.folder.name) await renameFolder(dialog.folder.id, name); }} />;
  }
  if (dialog.kind === "move-folder") {
    const f = dialog.folder;
    return <FolderPicker folders={folders} title={`Move “${f.name}” into…`} confirm="Move here" noneLabel="Top level"
      initial={tree.parentOf.get(f.id) || NO_FOLDER} disabled={subtree(tree, f.id)} onClose={onClose}
      onPick={async (to) => {
        await moveFolder(f.id, to);
        toast(to ? `Moved into “${pathLabel(tree, to)}”` : "Moved to the top level");
      }} />;
  }
  const n = dialog.ids.length;
  return <FolderPicker folders={folders} title={n === 1 ? "Move to folder" : `Move ${n} items to folder`} confirm="Move here" noneLabel="No folder"
    initial={dialog.from} onClose={onClose}
    onPick={async (to) => { await moveTo(dialog.ids, to, tree); dialog.done?.(); }} />;
}

/** Files items in a folder and says so. */
export async function moveTo(ids: string[], folderId: string, tree: FolderTree): Promise<void> {
  const changed = await moveDocs(ids, folderId);
  const where = folderId ? `“${tree.byId.get(folderId)?.name || "the folder"}”` : "no folder";
  toast(changed ? `Moved ${plural(changed, "item")} to ${where}` : `Already in ${where}`);
}

/** Asks, then deletes a folder (its contents move up a level). Returns true when deleted. */
export async function deleteFolder(f: Folder, tree: FolderTree, itemCount: number): Promise<boolean> {
  const kids = (tree.children.get(f.id) || []).length;
  const parentId = tree.parentOf.get(f.id) || NO_FOLDER;
  const up = parentId ? `“${tree.byId.get(parentId)?.name}”` : "the top level";
  const inside = [itemCount ? plural(itemCount, "item") : "", kids ? plural(kids, "folder") : ""].filter(Boolean).join(" and ");
  const q = `Delete the folder “${f.name}”?` + (inside ? ` The ${inside} inside move to ${up}. Nothing is removed from your library.` : "");
  if (!confirm(q)) return false;
  try {
    await removeFolder(f.id);
    toast(`Deleted “${f.name}”`);
    return true;
  } catch (e) {
    toast(`Couldn’t delete it. ${messageFor(e)}`, true);
    return false;
  }
}

/** ⋯ menu for a folder. */
export function FolderMenu({ folder, onAction, label }: { folder: Folder; onAction: (a: FolderAction, f: Folder) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { backToOpener(ref.current); setOpen(false); } };
    document.addEventListener("click", close);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", key); };
  }, [open]);
  const pick = (a: FolderAction) => { backToOpener(ref.current); setOpen(false); onAction(a, folder); };
  return (
    <span className="more fmore" ref={ref}>
      <button className={label ? "btn" : "btn ghost sm icon"} type="button" aria-label={label ? undefined : `Folder actions for ${folder.name}`}
        aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(!open); }}>
        <Icon name="more" />{label && <span>{label}</span>}
      </button>
      {open && (
        <div className="menu" role="menu" ref={focusMenu} onKeyDown={menuKeyDown}>
          <button type="button" role="menuitem" onClick={() => pick("new")}><Icon name="folder-plus" />New folder inside</button>
          <button type="button" role="menuitem" onClick={() => pick("rename")}><Icon name="pencil" />Rename</button>
          <button type="button" role="menuitem" onClick={() => pick("move")}><Icon name="folder-move" />Move to…</button>
          <button className="danger" type="button" role="menuitem" onClick={() => pick("delete")}><Icon name="trash" />Delete folder</button>
        </div>
      )}
    </span>
  );
}

// ── Dropping items onto folders (desktop) ─────────────────────────────
const dragged = (e: DragEvent): string[] | null => {
  try {
    const ids = JSON.parse(e.dataTransfer.getData(DRAG_TYPE) || "null");
    return Array.isArray(ids) ? ids.filter((x) => typeof x === "string") : null;
  } catch { return null; }
};
const carries = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes(DRAG_TYPE);

/** Props that make an element accept dragged library items. */
export function useDrop(onDrop: (ids: string[]) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => { if (carries(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOver(true); } },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => { setOver(false); const ids = dragged(e); if (ids?.length) { e.preventDefault(); onDrop(ids); } },
    },
  };
}

// ── What the folder menus do, for the sidebar and the library alike ───
/** Fired after items are dropped on a folder, so a selection in the list can clear. */
export const MOVED = "reader:items-moved";

export function useFolderActions({ folders, tree, counts, current }: { folders: Folder[]; tree: FolderTree; counts: Map<string, number>; current: string }) {
  const [dialog, setDialog] = useState<FolderDialog | null>(null);
  async function act(a: FolderAction, f: Folder) {
    if (a === "new") return setDialog({ kind: "new", parentId: f.id });
    if (a === "rename") return setDialog({ kind: "rename", folder: f });
    if (a === "move") return setDialog({ kind: "move-folder", folder: f });
    const parent = tree.parentOf.get(f.id) || NO_FOLDER;
    // Deleting the folder on screen goes up a level, where its items went.
    if (await deleteFolder(f, tree, counts.get(f.id) || 0) && current === f.id) navigate(folderHref(parent), { replace: true });
  }
  async function drop(ids: string[], to: string) {
    try { await moveTo(ids, to, tree); window.dispatchEvent(new Event(MOVED)); } catch (err) { toast(`Couldn’t move. ${messageFor(err)}`, true); }
  }
  return {
    act, drop, open: setDialog, isOpen: !!dialog,
    dialogs: <FolderDialogs dialog={dialog} folders={folders} tree={tree} onClose={() => setDialog(null)} />,
  };
}

// ── The sidebar's folder list ─────────────────────────────────────────
function readOpen(): Set<string> {
  try { const v = JSON.parse(prefs.get(KEYS.foldersOpen) || "[]"); return new Set(Array.isArray(v) ? v : []); } catch { return new Set(); }
}

/** `current`: "" = all items, UNFILED, a folder's id, or null when the library isn't on screen. */
export function FolderSide({ tree, counts, total, current, onAction, onNew, onDropDocs }: {
  tree: FolderTree; counts: Map<string, number>; total: number; current: string | null;
  onAction: (a: FolderAction, f: Folder) => void; onNew: () => void; onDropDocs: (ids: string[], folderId: string) => void;
}) {
  const [open, setOpen] = useState<Set<string>>(readOpen);
  // The folder being viewed is always visible: open its parents.
  useEffect(() => {
    if (!current) return;
    const path = pathTo(tree, current).slice(0, -1).map((f) => f.id);
    if (path.some((id) => !open.has(id))) setOpen((o) => new Set([...o, ...path]));
  }, [current, tree]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id: string) => setOpen((o) => {
    const n = new Set(o);
    if (n.has(id)) n.delete(id); else n.add(id);
    prefs.set(KEYS.foldersOpen, JSON.stringify([...n]));
    return n;
  });
  const unfiledDrop = useDrop((ids) => onDropDocs(ids, NO_FOLDER));
  const roots = tree.children.get(NO_FOLDER) || [];
  return (
    <div className="fside" role="group" aria-label="Folders">
      <a className="fnode top" href={hrefFor.library()} aria-current={current === "" ? "page" : undefined}>
        <span className="fdot" /><span className="fname">All items</span><span className="fcount">{total}</span>
      </a>
      {roots.length > 0 && (
        <>
          <a className={`fnode top${unfiledDrop.over ? " drop-ok" : ""}`} href={folderHref(UNFILED)} aria-current={current === UNFILED ? "page" : undefined} {...unfiledDrop.props}>
            <span className="fdot" /><span className="fname">Not in a folder</span><span className="fcount">{counts.get(NO_FOLDER) || 0}</span>
          </a>
          <ul className="ftree" aria-label="Folders">
            {roots.map((id) => <Node key={id} id={id} depth={0} {...{ tree, counts, current, open, toggle, onAction, onDropDocs }} />)}
          </ul>
        </>
      )}
      <button className="fnode top fnew" type="button" onClick={onNew}><Icon name="plus" /><span className="fname">New folder</span></button>
    </div>
  );
}

function Node({ id, depth, tree, counts, current, open, toggle, onAction, onDropDocs }: {
  id: string; depth: number; tree: FolderTree; counts: Map<string, number>; current: string | null; open: Set<string>;
  toggle: (id: string) => void; onAction: (a: FolderAction, f: Folder) => void; onDropDocs: (ids: string[], folderId: string) => void;
}) {
  const f = tree.byId.get(id)!;
  const kids = tree.children.get(id) || [];
  const isOpen = open.has(id);
  const drop = useDrop((ids) => onDropDocs(ids, id));
  return (
    <li>
      <div className={`fnode${drop.over ? " drop-ok" : ""}`} style={{ "--d": depth } as CSSProperties} aria-current={current === id ? "page" : undefined} {...drop.props}>
        {kids.length ? (
          <button className={`caret${isOpen ? " open" : ""}`} type="button" aria-label={`${isOpen ? "Close" : "Open"} ${f.name}`} aria-expanded={isOpen} onClick={() => toggle(id)}>
            <Icon name="chevron" />
          </button>
        ) : <span className="fdot" />}
        <a className="flink" href={folderHref(id)} title={f.name}><span className="fname">{f.name}</span></a>
        <span className="fcount">{counts.get(id) || 0}</span>
        <FolderMenu folder={f} onAction={onAction} />
      </div>
      {kids.length > 0 && isOpen && (
        <ul>
          {kids.map((k) => <Node key={k} id={k} depth={depth + 1} {...{ tree, counts, current, open, toggle, onAction, onDropDocs }} />)}
        </ul>
      )}
    </li>
  );
}

// ── In the main column: where you are, and the folders inside ─────────
export function Crumbs({ tree, current }: { tree: FolderTree; current: string }) {
  if (!current) return null;
  const path = current === UNFILED ? [] : pathTo(tree, current).slice(0, -1);
  return (
    <nav className="crumbs" aria-label="Folder path">
      <a href={hrefFor.library()}>Library</a>
      {path.map((f) => <span key={f.id}><span aria-hidden="true">›</span> <a href={folderHref(f.id)}>{f.name}</a></span>)}
    </nav>
  );
}

export function FolderTiles({ tree, counts, under, showUnfiled, onAction, onDropDocs }: {
  tree: FolderTree; counts: Map<string, number>; under: string; showUnfiled: boolean;
  onAction: (a: FolderAction, f: Folder) => void; onDropDocs: (ids: string[], folderId: string) => void;
}) {
  const kids = tree.children.get(under) || [];
  if (!kids.length && !showUnfiled) return null;
  return (
    <div className="ftiles" role="list" aria-label="Folders">
      {kids.map((id) => <Tile key={id} f={tree.byId.get(id)!} tree={tree} n={counts.get(id) || 0} onAction={onAction} onDropDocs={onDropDocs} />)}
      {showUnfiled && (
        <a className="ftile soft" role="listitem" href={folderHref(UNFILED)}>
          <Icon name="inbox" /><span className="ft"><b>Not in a folder</b><span>{plural(counts.get(NO_FOLDER) || 0, "item")}</span></span>
        </a>
      )}
    </div>
  );
}

function Tile({ f, tree, n, onAction, onDropDocs }: {
  f: Folder; tree: FolderTree; n: number; onAction: (a: FolderAction, f: Folder) => void; onDropDocs: (ids: string[], folderId: string) => void;
}) {
  const sub = (tree.children.get(f.id) || []).length;
  const drop = useDrop((ids) => onDropDocs(ids, f.id));
  return (
    <div className={`ftile${drop.over ? " drop-ok" : ""}`} role="listitem" {...drop.props}>
      <a className="flink" href={folderHref(f.id)} title={f.name}>
        <Icon name="folder" />
        <span className="ft"><b>{f.name}</b><span>{plural(n, "item")}{sub ? ` · ${plural(sub, "folder")}` : ""}</span></span>
      </a>
      <FolderMenu folder={f} onAction={onAction} />
    </div>
  );
}

export { countItems };
