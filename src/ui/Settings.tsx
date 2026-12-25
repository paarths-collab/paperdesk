import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { AiEffort, AiEngine, Settings as SettingsT } from "../lib/types";
import {
  exportNotesMarkdown, importAll, importPrototype, useAiSettings, useAiUsage,
} from "./deps";
import { AiControls } from "./AiControls";
import { Icon } from "./icons";
import { toast } from "./toast";
import { setAutoSync, syncNow, useSyncStatus } from "../lib/autoSync";
import { isLocalReader, signOut } from "../lib/workspace";
import { messageFor } from "./errors";
import { ModePicker, saveSettings, useSettings } from "./common";
import { downloadBlob, stamp } from "./download";
import { ago, downloadBackup, useLastExport } from "./backup";
import { HighlightPicker, ToneCards } from "./ColourChoices";
import { VIEW_TONES, themeFor, type ResolvedMode } from "../reader/appearance";
import { bookmarkletCode } from "./capture-logic";
import type { Route } from "./router";
import { Section } from "./settings/parts";
import { ReadingSection } from "./settings/ReadingSection";
import { LearningSection } from "./settings/LearningSection";
import { ShortcutsSection } from "./settings/ShortcutsSection";
import { PrivacySection } from "./settings/PrivacySection";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** "2 items, 3 highlights and 1 note" (notes left out when there are none). */
export function counted(r: { docs: number; highlights: number; notes?: number }): string {
  const parts = [plural(r.docs, "item"), plural(r.highlights, "highlight"), ...(r.notes ? [plural(r.notes, "note")] : [])];
  return parts.length > 2 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts.join(" and ");
}

/** The tabs, and the sections each one holds. "#/settings?section=<id>" opens the tab that section is on. */
const TABS: { label: string; sections: string[] }[] = [
  { label: "Appearance", sections: ["appearance", "colours"] },
  { label: "Reading", sections: ["reading", "learning", "shortcuts"] },
  { label: "AI and privacy", sections: ["ai", "privacy", "voice"] },
  { label: "Backup and storage", sections: ["backup", "storage"] },
  { label: "Capture", sections: ["capture"] },
  { label: "Sync", sections: ["devices"] },
];

export function Settings({ route }: { route: Route }) {
  const settings = useSettings();
  const section = route.params.get("section") || "";
  const tab = TABS.find((t) => t.sections.includes(section)) || TABS[0];

  // The first section of a tab starts at the top of the page, tabs in view; a later one is scrolled to.
  useEffect(() => {
    if (tab.sections.indexOf(section) > 0) document.getElementById(section)?.scrollIntoView?.({ block: "start" });
    else document.documentElement.scrollTop = 0;
  }, [route]); // eslint-disable-line react-hooks/exhaustive-deps

  const group = (id: string, children: ReactNode) => <div hidden={!tab.sections.includes(id)}>{children}</div>;
  return (
    <main className="wrap page settings">
      <h1>Settings</h1>
      <nav className="seg tabs" aria-label="Settings">
        {TABS.map((t) => <a key={t.label} href={`#/settings?section=${t.sections[0]}`} aria-current={t === tab ? "page" : undefined}>{t.label}</a>)}
      </nav>
      {group("appearance", <>
      <Appearance settings={settings} />
      <Colours settings={settings} />
      </>)}
      {group("reading", <>
      <ReadingSection settings={settings} />
      <LearningSection settings={settings} />
      <ShortcutsSection settings={settings} />
      </>)}
      {group("ai", <>
      <AiSection settings={settings} active={tab.sections.includes("ai")} />
      <PrivacySection settings={settings} />
      <Section id="voice" title="Voice dictation" lead="Choose the microphone in a note or article notepad, then Dictate. Stop to transcribe and insert your words.">
        <p className="muted">Voice uses OpenAI independently of the text AI switch. Each recording stops at two minutes or 1 MB. You can also upload audio of up to two minutes. Recordings and transcript copies stay in Recovery on this device; saved notes can sync across devices.</p>
        <p><a href="#/recovery">Open saved voice recordings</a></p>
      </Section>
      </>)}
      {group("backup", <><Backup /><Devices /></>)}
      {group("capture", <CaptureHelp />)}
      {group("devices", <SyncSettings />)}
    </main>
  );
}

const EFFORTS: [AiEffort, string][] = [["auto", "Auto"], ["none", "None"], ["low", "Low"], ["medium", "Medium"], ["high", "High"]];

function Meter({ label, c }: { label: string; c: { used: number; limit: number } }) {
  const pct = c.limit ? Math.min(100, Math.round((c.used / c.limit) * 100)) : 0;
  return (
    <div className="meter">
      <div className="meter-top"><span>{label}</span><span className="mono">{c.used} / {c.limit}</span></div>
      <div className="bar" role="progressbar" aria-label={`${label} used today`} aria-valuemin={0} aria-valuemax={c.limit} aria-valuenow={Math.min(c.used, c.limit)} aria-valuetext={c.used + " used, limit " + c.limit}><span style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function AiSection({ settings, active }: { settings: SettingsT; active: boolean }) {
  const ai = settings.ai;
  const usage = useAiUsage(), { available } = useAiSettings();
  const [country, setCountry] = useState(ai.country);
  useEffect(() => setCountry(ai.country), [ai.country]);
  const set = (patch: Partial<SettingsT["ai"]>) => saveSettings({ ai: { ...ai, ...patch } });
  return (
    <Section id="ai" title="AI" lead="Ask about what you read, sort new items, and help with notes. Nothing changes in your library or notes until you accept it.">
      <div className="set-row">
        <div><b>Use AI</b><p className="muted">{ai.enabled ? "On. Turn it off for a plain reader and notepad." : "Off. Paperdesk works fully without it; sorting uses simple keyword rules."}</p></div>
        <button type="button" className="switch" aria-pressed={ai.enabled} aria-label="Use AI" onClick={() => set({ enabled: !ai.enabled })} />
      </div>
      {ai.enabled && (
        <>
          <div className="set-row">
            <div><b>Default model</b><p className="muted">Choose which preset to use for questions and notes. Deeper allows longer answers. You can switch for a single question.</p></div>
            <div className="seg" role="group" aria-label="Default model">
              {([["quick", "Quick"], ["deeper", "Deeper"]] as const).map(([v, l]) => (
                <button key={v} type="button" aria-pressed={ai.model === v} onClick={() => set({ model: v })}>{l}</button>
              ))}
            </div>
          </div>
        </>
      )}
      {usage && !available && ai.enabled && (
        <p className="warn-note" role="status">AI isn’t set up on this server yet: it needs an OpenAI key. {isLocalReader() ? "Put OPENAI_API_KEY in .env.local and restart Paperdesk." : "Add OPENAI_API_KEY to the server’s variables and deploy it again."} Everything else works without it.</p>
      )}
      {/* What few people need, and never while reading, stays folded away. */}
      <details className="adv set-more">
        <summary>Models, spending and limits</summary>
        {ai.enabled && (
          <>
            <div className="set-row">
              <div><b>Thinking effort</b><p className="muted">Auto picks a sensible level for each task. Higher levels are slower and cost more.</p></div>
              <div className="seg" role="group" aria-label="Thinking effort">
                {EFFORTS.map(([v, l]) => <button key={v} type="button" aria-pressed={ai.effort === v} onClick={() => set({ effort: v })}>{l}</button>)}
              </div>
            </div>
            <div className="set-row">
              <div><b>Country for web search</b><p className="muted">Two letters, such as IN, GB or US. Without it, web search assumes the US.</p></div>
              <input className="country" value={country} maxLength={2} aria-label="Country for web search" placeholder="—"
                onChange={(e) => setCountry(e.target.value.toUpperCase())}
                onBlur={() => { if (/^([A-Z]{2})?$/.test(country)) { if (country !== ai.country) set({ country }); } else setCountry(ai.country); }} />
            </div>
          </>
        )}
        {active && <AiControls />}
        {usage && (
          <div className="set-row col">
            <div><b>Today’s use</b><p className="muted">Attempts count toward daily limits, which reset at midnight UTC.</p></div>
            <div className="meters">
              <Meter label="Quick" c={usage.quick} />
              <Meter label="Deeper" c={usage.deeper} />
              <Meter label="Web searches" c={usage.web} />
              {usage.voice && <Meter label="Voice" c={usage.voice} />}
            </div>
          </div>
        )}
      </details>
    </Section>
  );
}

function Appearance({ settings }: { settings: SettingsT }) {
  const app = settings.tones?.app || { light: "white", dark: "night", eyesafe: "amber" };
  const setTone = (mode: ResolvedMode, tone: string) =>
    saveSettings({ tones: { ...settings.tones, app: { ...app, [mode]: tone } } });
  return (
    <Section id="appearance" title="Appearance">
      <div className="set-row">
        <div><b>Mode</b><p className="muted">Eye safe is a warm, low-glare page with less blue light; at night, dim the screen as well. Auto follows your device.</p></div>
        <ModePicker mode={settings.mode} labels />
      </div>
      <div className="set-row">
        <div><b>Reading look</b><p className="muted">Auto uses Pocket on phones and Studio on bigger screens.</p></div>
        <div className="seg" role="group" aria-label="Reading look">
          {([["auto", "Auto"], ["pocket", "Pocket"], ["studio", "Studio"]] as const).map(([v, l]) => (
            <button key={v} type="button" aria-pressed={settings.look === v} onClick={() => saveSettings({ look: v })}>{l}</button>
          ))}
        </div>
      </div>
      <div className="looks">
        <div className="look"><b>Pocket</b><p>Quiet and phone-first. Just the text, a mini audio player and a bottom bar. Best for relaxed reading and listening.</p></div>
        <div className="look"><b>Studio</b><p>Built for studying on a bigger screen. Reading goal, contents, a map of your highlights, and a research panel beside the text.</p></div>
      </div>
      <div className="set-row col">
        <div><b>Page colour</b><p className="muted">For the library, notes and these settings. Each reading look keeps its own; change it in the text settings while you read.</p></div>
        <div className="tone-groups">
          {([["light", "Light"], ["dark", "Dark"], ["eyesafe", "Eye safe"]] as const).map(([mode, label]) => (
            <div key={mode}>
              <h3>{label}</h3>
              <ToneCards tones={VIEW_TONES.app[mode]} value={themeFor(settings, "app", mode)} label={`${label} page colour`} onPick={(id) => setTone(mode, id)} />
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
}

function Colours({ settings }: { settings: SettingsT }) {
  return (
    <Section id="colours" title="Highlight colours" lead="Pick up to 6 of the 10 for your highlight menu. Each one is mixed for the page colour you read on, so the words stay easy to read.">
      <HighlightPicker colors={settings.colors} onColors={(colors) => saveSettings({ colors })} toast={toast} />
    </Section>
  );
}

function Backup() {
  const [busy, setBusy] = useState<string | null>(null);
  const last = useLastExport();
  const backupFile = useRef<HTMLInputElement>(null);
  const protoFile = useRef<HTMLInputElement>(null);

  async function run(what: string, fn: () => Promise<void>) {
    if (busy) return;
    setBusy(what);
    try { await fn(); } catch (err) { toast(messageFor(err), true); } finally { setBusy(null); }
  }
  const exportJson = () => run("json", downloadBackup);
  const exportMd = () => run("md", async () => {
    downloadBlob(await exportNotesMarkdown(), `paperdesk-notes-${stamp()}.md`);
    toast("Notes downloaded");
  });
  const importFrom = (kind: "backup" | "prototype", file: File) => run(kind, async () => {
    const r = kind === "backup" ? await importAll(file) : await importPrototype(file);
    toast(r.warning ? `Imported ${counted(r)}. ${r.warning}` : `Imported ${counted(r)}`, !!r.warning);
  });

  return (
    <Section id="backup" title="Back up and restore" lead="Sync also shares edits and deletions. Download a separate backup regularly to protect your library.">
      <div className="set-row">
        <div><b>Everything</b><p className="muted">Articles, highlights, notes, folders and settings in one file. Last full backup: {ago(last)}.</p></div>
        <button className="btn primary" type="button" onClick={exportJson} disabled={!!busy}><Icon name="download" />{busy === "json" ? "Preparing…" : "Export everything (JSON)"}</button>
      </div>
      <div className="set-row">
        <div><b>Notes only</b><p className="muted">Readable anywhere, but not a full backup. Voice recordings aren’t in either file; download their audio from Recovery.</p></div>
        <button className="btn" type="button" onClick={exportMd} disabled={!!busy}><Icon name="note" />{busy === "md" ? "Preparing…" : "Export notes (Markdown)"}</button>
      </div>
      <div className="set-row">
        <div><b>Bring a backup in</b><p className="muted">Importing merges: nothing is deleted, and where an item exists in both, the newer copy wins.</p></div>
        <button className="btn" type="button" onClick={() => backupFile.current?.click()} disabled={!!busy}><Icon name="upload" />{busy === "backup" ? "Importing…" : "Import a backup"}</button>
      </div>
      <div className="set-row">
        <div><b>From the prototype</b><p className="muted">First press “Export for the new app” in the prototype’s library.</p></div>
        <button className="btn" type="button" onClick={() => protoFile.current?.click()} disabled={!!busy}><Icon name="upload" />{busy === "prototype" ? "Importing…" : "Import from the prototype"}</button>
      </div>
      <div className="set-row">
        <div><b>Something missing?</b><p className="muted">Deleted items, earlier versions of notes, and automatic snapshots of the library.</p></div>
        <a className="btn" href="#/recovery"><Icon name="history" />Trash, versions and recovery snapshots</a>
      </div>
      <input ref={backupFile} type="file" accept="application/json,.json" hidden aria-label="Backup file"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importFrom("backup", f); }} />
      <input ref={protoFile} type="file" accept="application/json,.json" hidden aria-label="Prototype export file"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importFrom("prototype", f); }} />
    </Section>
  );
}

function CaptureHelp() {
  const link = useRef<HTMLAnchorElement>(null);
  const origin = typeof location !== "undefined" ? location.origin : "";
  const code = bookmarkletCode(origin);
  // React refuses javascript: links, so the bookmarklet's address is set by hand.
  useEffect(() => { link.current?.setAttribute("href", code); }, [code]);
  const copy = (text: string, what: string) =>
    navigator.clipboard?.writeText(text).then(() => toast(`${what} copied`), () => toast("Copy blocked by the browser")) ?? toast("Copy blocked by the browser");
  return (
    <Section id="capture" title="Capture from my browser" lead="For sites that block Paperdesk’s own download, or pages you’re signed in to: your browser already has the page, so it sends it straight to Paperdesk.">
      <h3>On a computer</h3>
      <ol className="steps">
        <li>Show your browser’s bookmarks bar.</li>
        <li>Drag this button onto it: <a ref={link} className="btn bookmarklet" onClick={(e) => { e.preventDefault(); toast("Drag it to your bookmarks bar instead of clicking it here"); }} draggable>Save to Paperdesk</a></li>
        <li>On an article, click <b>Save to Paperdesk</b> in the bookmarks bar. Paperdesk opens in a new window with the article ready to save.</li>
      </ol>
      <p className="muted small">Can’t drag? <button className="linkish" type="button" onClick={() => copy(code, "Bookmarklet")}>Copy the bookmarklet</button>, add any bookmark, and paste it as the bookmark’s address. If a site won’t let Paperdesk open a window, the page is copied instead; then press Paste captured page in Paperdesk’s Capture screen.</p>

      <p className="muted small">{isLocalReader() ? "This local app runs on this computer. A phone cannot open this computer’s localhost address." : "Sign in on each device and enable Sync to share your library."} Use the same browser and address for your saved library, and export backups to keep a separate copy.</p>
    </Section>
  );
}

function Devices() {
  const [protectedStorage, setProtectedStorage] = useState<boolean | null>(null);
  useEffect(() => { void navigator.storage?.persisted?.().then(setProtectedStorage).catch(() => {}); }, []);
  return <Section id="storage" title="Local storage" lead="This browser keeps an offline copy of your library. OpenAI is used only when you ask for AI assistance or transcription.">
    <div className="set-row"><div><b>Offline storage</b><p className="muted">{protectedStorage ? "This browser has granted persistent storage. Independent backups still protect against device loss or browser data removal." : "Ask the browser to retain offline readings and notes. Keep a separate backup file as well."}</p></div>
      {!protectedStorage && <button className="btn" onClick={async () => { const result = await navigator.storage?.persist?.(); setProtectedStorage(!!result); toast(result ? "Persistent offline storage enabled" : "The browser hasn't granted persistent storage. Your library is still saved here."); }}>Protect offline storage</button>}
    </div>
    {protectedStorage === false && <p className="status err" role="status">This browser hasn’t promised to keep your library. If storage runs low it may be cleared, snapshots included, so export a backup file regularly (Back up and restore, above).</p>}
  </Section>;
}

function SyncSettings() {
  const local = isLocalReader();
  const { enabled, busy, error, warning, last } = useSyncStatus();
  const [leaving, setLeaving] = useState(false);
  async function leave() {
    setLeaving(true);
    try { await signOut(); }
    catch { setLeaving(false); toast("Still signed in. Check your connection and try again.", true); }
  }
  return <Section id="devices" title="Sync your library" lead="Use the same items, highlights, notes, flashcards and actions on all your devices, and read on where you stopped.">
    {local && <p className="muted">To sync from localhost, configure your deployed address with setup:hosted and restart the local server. Turn on sync here first, then sign in on your phone and turn it on there.</p>}
    <div className="set-row"><div><b>Automatic sync</b>
      <p role="status" className="muted">{!enabled ? "Off · Saved in this browser" : busy ? "Syncing…" : error ? "Waiting to retry" : last ? "Last synced " + new Date(last).toLocaleString() : "Waiting for first sync"}</p></div>
      <button type="button" className={enabled ? "btn" : "btn primary"} onClick={() => setAutoSync(!enabled)}>{enabled ? "Turn off sync" : "Turn on sync"}</button>
    </div>
    <p className="muted">Turning this on joins the items here, Trash included, with the library on your server. Changes sync while Paperdesk is open and when you reconnect. Backups, settings, voice recordings and version history stay on this device.</p>
    {enabled && <button type="button" className="btn" disabled={busy} onClick={() => void syncNow()}>Sync now</button>}
    {error && <p role="alert" className="status err">{error}</p>}
    {warning && <p role="status">{warning} <a href="#/recovery">Open Recovery</a></p>}
    {!local && <div className="set-row"><div><b>Private library</b>
      <p className="muted">Sign in with the same password on your other devices. Signing out closes this browser’s session. Offline copies stay in this browser.</p></div>
      <button className="btn" disabled={leaving} onClick={() => void leave()}>{leaving ? "Signing out…" : "Sign out"}</button></div>}
    <p className="muted small">Turning off sync keeps both copies. Use <a href="#/settings?section=backup">Backup and storage</a> for a separate export.</p>
  </Section>;
}
