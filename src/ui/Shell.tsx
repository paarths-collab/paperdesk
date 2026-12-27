import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ago, backupDue, downloadBackup, useLastExport } from "./backup";
import { docFolders, getSettings, listCards, useLive } from "./deps";
import { messageFor } from "./errors";
import { JUMP_KEY, openJump } from "./explore/QuickKey";
import { countItems, FolderSide, UNFILED, useFolderActions, useFolders } from "./Folders";
import { Icon } from "./icons";
import { countToday } from "./practice/sitting";
import { KEYS, prefs } from "./prefs";
import { hrefFor, type Route, type RouteName } from "./router";
import { toast } from "./toast";
import { WorkspaceStatus } from "./WorkspaceStatus";
import { NO_FOLDER } from "../lib/folders";
import "./shell.css";

type Tab = { name: RouteName; href: string; label: string; icon: string };
const FEED: Tab = { name: "home", href: hrefFor.home(), label: "Home", icon: "home" };
const LIBRARY: Tab = { name: "library", href: hrefFor.library(), label: "Library", icon: "inbox" };
const PRACTICE: Tab = { name: "practice", href: hrefFor.practice(), label: "Practice", icon: "cards" };
const ACTIONS: Tab = { name: "actions", href: hrefFor.actions(), label: "Actions", icon: "target" };
const INSIGHTS: Tab = { name: "insights", href: hrefFor.insights(), label: "Insights", icon: "chart" };
const SEARCH: Tab = { name: "explore", href: hrefFor.explore(), label: "Explore", icon: "search" };
const ADD: Tab = { name: "add", href: hrefFor.add(), label: "Add", icon: "upload" };
const NOTES: Tab = { name: "notes", href: hrefFor.notes(), label: "Notes", icon: "note" };
const HIGHLIGHTS: Tab = { name: "notes", href: hrefFor.notes() + "?view=highlights", label: "Highlights", icon: "marker" };
const SETTINGS: Tab = { name: "settings", href: hrefFor.settings(), label: "Settings", icon: "settings" };
const RECOVERY: Tab = { name: "recovery", href: hrefFor.recovery(), label: "Recovery", icon: "history" };

/** Which tab a screen belongs to: Capture is a way to add, and an item's page is part of the library. */
const HOME: Partial<Record<RouteName, RouteName>> = { capture: "add", bring: "add", books: "add", following: "home", item: "library", login: "library", setup: "settings" };

const wideQuery = typeof matchMedia === "function" ? matchMedia("(min-width: 1000px)") : null;
const watchWide = (on: () => void) => { wideQuery?.addEventListener("change", on); return () => wideQuery?.removeEventListener("change", on); };
/** Room for the full sidebar? */
const useWide = () => useSyncExternalStore(watchWide, () => (wideQuery ? wideQuery.matches : true));

/** The frame around every screen but the reader: a full sidebar when there is room, a slim rail when there
 *  isn't (or when it's folded), and tabs along the bottom on phones (that last switch is in CSS). */
export function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const wide = useWide();
  const [folded, setFolded] = useState(() => prefs.get(KEYS.sideFolded) === "1");
  const slim = !wide || folded;
  const fold = (v: boolean) => { setFolded(v); prefs.set(KEYS.sideFolded, v ? "1" : "0"); };
  const active = HOME[route.name] || route.name;
  const highlights = active === "notes" && !route.id && route.params.get("view") === "highlights";
  const due = useLive(() => Promise.all([listCards(), getSettings()]).then(([c, s]) => countToday(c, s.recall.perDay), () => 0), [], 0); // today's share, not the whole pile
  const tab = (t: Tab) => {
    const waiting = t === PRACTICE && due > 0 ? due : 0;
    return (
      <a key={t.href} className={`tab tab-${t.icon}`} href={t.href} title={waiting ? `${t.label}: ${waiting} due` : t.label} aria-current={active === t.name && highlights === (t === HIGHLIGHTS) ? "page" : undefined}>
        <Icon name={t.icon} />
        <span>{t.label}</span>
        {waiting > 0 && <i className="tab-due" aria-label={`${waiting} due`}>{waiting > 99 ? "99+" : waiting}</i>}
      </a>
    );
  };
  return (
    <div className={`shell${slim ? " slim" : ""}`}>
      {slim ? (
        <nav className="nav" aria-label="Main">
          <a className="brand" href={hrefFor.home()} aria-label="Paperdesk"><Mark /></a>
          {[FEED, LIBRARY, SEARCH, NOTES, HIGHLIGHTS, PRACTICE, ACTIONS, INSIGHTS].map(tab)}
          <CreateMenu />
          <a className="rail-profile" href={hrefFor.settings()} aria-label="Settings" title="Settings" aria-current={active === "settings" ? "page" : undefined}>P</a>
          {wide && <button className="rail-expand" type="button" aria-label="Show the sidebar" title="Show the sidebar" onClick={() => fold(false)}><Icon name="lines" /></button>}
        </nav>
      ) : <Sidebar route={route} tab={tab} onFold={() => fold(true)} />}
      <div className="content">{children}{slim && route.name === "library" && <WorkspaceStatus />}</div>
    </div>
  );
}

function Mark() {
  return <img className="mark" src="/icons/margin-note.svg" width="32" height="32" alt="" />;
}

function CreateMenu() {
  const [open, setOpen] = useState(false);
  // Links that are being fetched slowly carry on where they were left.
  useEffect(() => { void import("../lib/later").then((m) => m.run()).catch(() => {}); }, []);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return <div className="rail-create" ref={box}>
    <button type="button" ref={trigger} aria-expanded={open} aria-label="Create" title="Create" onClick={() => setOpen(!open)}><Icon name="plus" /></button>
    {open && <div className="menu" onClick={() => setOpen(false)}>
      <a href={hrefFor.notes() + "?new=1"}><Icon name="note" />Note</a>
      <a href={hrefFor.add()}><Icon name="book" />Article</a>
      <a href={hrefFor.add("paste")}><Icon name="clipboard" />Paste text</a>
      <a href={hrefFor.add("file")}><Icon name="upload" />Upload a file</a>
      {/* Three ways that are wanted now and then, behind one. (Opening them leaves the menu open.) */}
      <details onClick={(e) => { if ((e.target as Element).closest("summary")) e.stopPropagation(); }}>
        <summary><Icon name="chevron" />Books, blogs and apps</summary>
        <a href={hrefFor.books()}><Icon name="search" />Find a free book</a>
        <a href={hrefFor.following()}><Icon name="refresh" />Follow a blog or newsletter</a>
        <a href={hrefFor.bring()}><Icon name="bookmark" />From Kindle, Kobo and others</a>
      </details>
    </div>}
  </div>;
}

function Sidebar({ route, tab, onFold }: { route: Route; tab: (t: Tab) => ReactNode; onFold: () => void }) {
  const { folders, tree } = useFolders();
  const places = useLive(() => docFolders().catch(() => []), [], []);
  const counts = useMemo(() => countItems(tree, places), [tree, places]);
  const [foldPreference, setFoldPreference] = useState(() => prefs.get(KEYS.foldersHidden));
  const hidden = foldPreference === "1" || (!foldPreference && !folders.length);
  // In the library: the folder on screen. On an item's page: the folder it was opened from.
  const asked = route.params.get("folder") || "";
  const inLibrary = route.name === "library" || route.name === "item" || route.name === "login";
  const current = inLibrary ? (asked === UNFILED || tree.byId.has(asked) ? asked : "") : null;
  const actions = useFolderActions({ folders, tree, counts, current: route.name === "library" && current ? current : "" });
  const toggle = () => { setFoldPreference(hidden ? "0" : "1"); prefs.set(KEYS.foldersHidden, hidden ? "0" : "1"); };
  return (
    <>
      <nav className="nav" aria-label="Main">
        <div className="nav-top">
          <a className="brand" href={hrefFor.home()}><Mark /><span>Paperdesk</span></a>
          <button className="btn ghost icon nav-fold" type="button" aria-label="Fold the sidebar" title="Fold the sidebar" onClick={onFold}><Icon name="panel" /></button>
        </div>
        <div className="nav-tools">
          <button className="nav-jump" type="button" onClick={openJump}><Icon name="search" /><span>Jump to…</span><kbd>{JUMP_KEY}</kbd></button>
          <CreateMenu />
        </div>
        <div className="nav-scroll">
          <div className="nav-group">
            {tab(FEED)}
            <div className="nav-head">
              {tab(LIBRARY)}
              <button className={`caret${hidden ? "" : " open"}`} type="button" aria-expanded={!hidden} aria-label={hidden ? "Show folders" : "Hide folders"} onClick={toggle}><Icon name="chevron" /></button>
            </div>
            {!hidden && <FolderSide tree={tree} counts={counts} total={places.length} current={current} onAction={actions.act}
              onNew={() => actions.open({ kind: "new", parentId: NO_FOLDER })} onDropDocs={actions.drop} />}
            {tab(SEARCH)}{tab(ADD)}
          </div>
          <div className="nav-group">
            <p className="nav-label">Learning</p>
            {tab(NOTES)}{tab(HIGHLIGHTS)}{tab(PRACTICE)}{tab(ACTIONS)}{tab(INSIGHTS)}
          </div>
          <div className="nav-group nav-utilities">{tab(SETTINGS)}{tab(RECOVERY)}</div>
          <BackupCard />
        </div>
      </nav>
      {/* Outside the nav, whose stacking order would put a dialog under the page. */}
      {actions.dialogs}
    </>
  );
}

/** Where the library lives and when it was last saved to a file, with the button that does it. */
function BackupCard() {
  const last = useLastExport();
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await downloadBackup(); } catch (e) { toast(messageFor(e), true); } finally { setBusy(false); }
  };
  const fresh = last > 0 && !backupDue(last, last, 0);
  return (
    <section className="nav-card" aria-label="Backup">
      <WorkspaceStatus compact />
      <p>{last ? `Last backup ${ago(last)}.` : "No backup yet."} <a href="#/settings?section=backup">Backup settings</a></p>
      <button className={`btn wide${fresh ? " ghost" : ""}`} type="button" disabled={busy} onClick={() => void save()}>{busy ? "Preparing…" : "Back up now"}</button>
    </section>
  );
}
