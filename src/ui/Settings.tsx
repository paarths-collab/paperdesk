import { Everything } from "./export/Everything";
import { TakeButton } from "./export/TakeButton";
import { useService, voiceName } from "../lib/service";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { AiEffort, AiEngine, Settings as SettingsT } from "../lib/types";
import {
  exportNotesMarkdown, filesSize, importAll, takeLook, useAiSettings, useAiUsage, useLive,
} from "./deps";
import { AiControls } from "./AiControls";
import { Icon } from "./icons";
import { LettersSection } from "./settings/LettersSection";
import { ConnectSection } from "./settings/ConnectSection";
import { toast } from "./toast";
import { setAutoSync, syncNow, useSyncStatus } from "../lib/autoSync";
import { useOnline } from "../lib/online";
import { isLocalReader, signOut } from "../lib/workspace";
import { messageFor } from "./errors";
import { TooLong } from "./TooLong";
import { ModePicker, saveSettings, useSettings } from "./common";
import { downloadBlob, stamp } from "./download";
import { ago, downloadBackup, useLastExport } from "./backup";
import { ToneCards } from "./ColourChoices";
import { VIEW_TONES, themeFor, type ResolvedMode } from "../reader/appearance";
import { deviceWidth, layoutsOf, sizeFor, withoutOwn } from "../reader/layouts";
import type { Route } from "./router";
import { Section } from "./settings/parts";
import { CaptureSection } from "./settings/CaptureSection";
import { ColoursSection } from "./settings/ColoursSection";
import { ReadingSection } from "./settings/ReadingSection";
import { LearningSection } from "./settings/LearningSection";
import { QuestionsSection } from "./settings/QuestionsSection";
import { ShortcutsSection } from "./settings/ShortcutsSection";
import { PrivacySection } from "./settings/PrivacySection";
import { count, size, StorageSection } from "./settings/StorageSection";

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
  { label: "Capture", sections: ["capture", "letters", "connect"] },
  { label: "Sync", sections: ["devices"] },
];

export function Settings({ route }: { route: Route }) {
  const settings = useSettings(), service = useService();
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
      <ColoursSection settings={settings} active={tab.sections.includes("colours")} />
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
        <p className="muted">{voiceName(service) ? `Voice uses ${voiceName(service)}.` : "This server can’t turn speech into text, so nothing is sent."} With AI off nothing is sent: a recording is only kept on this device. Each recording stops at two minutes or 1 MB. You can also upload audio of up to two minutes. Recordings and transcript copies stay in Recovery on this device; saved notes can sync across devices.</p>
        <p><a href="#/recovery">Open saved voice recordings</a></p>
      </Section>
      </>)}
      {group("backup", <><Backup /><StorageSection /></>)}
      {group("capture", <><CaptureSection /><LettersSection active={tab.sections.includes("letters")} /><ConnectSection active={tab.sections.includes("connect")} /></>)}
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
  const usage = useAiUsage(), { available } = useAiSettings(), service = useService();
  const [country, setCountry] = useState(ai.country);
  useEffect(() => setCountry(ai.country), [ai.country]);
  const set = (patch: Partial<SettingsT["ai"]>) => saveSettings({ ai: { ...ai, ...patch } });
  return (
    <Section id="ai" title="AI" lead="Ask about what you read, sort new items, and help with notes. Nothing changes in your library or notes until you accept it.">
      <div className="set-row">
        <div><b>Use AI</b><p className="muted">{ai.enabled ? "On. Turn it off for a plain reader and notepad." : "Off. Paperdesk works fully without it; sorting uses simple keyword rules."}</p></div>
        <button type="button" className="switch" aria-pressed={ai.enabled} aria-label="Use AI" onClick={() => set({ enabled: !ai.enabled })} />
      </div>
      <div className="set-row">
        <div><b>Look up words in Wiktionary and Wikipedia</b><p className="muted">No AI. When you look a word up, only that word is sent there, through Paperdesk’s server. Never the sentence.</p></div>
        <button type="button" className="switch" aria-pressed={settings.lookUp !== false} aria-label="Look up words in Wiktionary and Wikipedia" onClick={() => saveSettings({ lookUp: settings.lookUp === false })} />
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
      <QuestionsSection settings={settings} />
      {usage && !available && ai.enabled && (
        <p className="warn-note" role="status">AI isn’t set up on this server yet: {service.openAi ? <>it needs an OpenAI key. {isLocalReader() ? "Put OPENAI_API_KEY in .env.local and restart Paperdesk." : "Add OPENAI_API_KEY to the server’s variables and deploy it again."}</> : "the settings for the other AI service aren’t complete."} Everything else works without it.</p>
      )}
      {/* What few people need, and never while reading, stays folded away. */}
      <details className="adv set-more">
        <summary>Models, spending and limits</summary>
        {ai.enabled && (
          <>
            {service.openAi && <div className="set-row">
              <div><b>Thinking effort</b><p className="muted">Auto picks a sensible level for each task. Higher levels are slower and cost more.</p></div>
              <div className="seg" role="group" aria-label="Thinking effort">
                {EFFORTS.map(([v, l]) => <button key={v} type="button" aria-pressed={ai.effort === v} onClick={() => set({ effort: v })}>{l}</button>)}
              </div>
            </div>}
            {service.webSearch && <div className="set-row">
              <div><b>Country for web search</b><p className="muted">Two letters, such as IN, GB or US. Without it, web search assumes the US.</p></div>
              <input className="country" value={country} maxLength={2} aria-label="Country for web search" placeholder="—"
                onChange={(e) => setCountry(e.target.value.toUpperCase())}
                onBlur={() => { if (/^([A-Z]{2})?$/.test(country)) { if (country !== ai.country) set({ country }); } else setCountry(ai.country); }} />
            </div>}
          </>
        )}
        {active && <AiControls />}
        {usage && (
          <div className="set-row col">
            <div><b>Today’s use</b><p className="muted">Attempts count toward daily limits, which reset at midnight UTC.</p></div>
            <div className="meters">
              <Meter label="Quick" c={usage.quick} />
              <Meter label="Deeper" c={usage.deeper} />
              {service.webSearch && <Meter label="Web searches" c={usage.web} />}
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
  // The look in use on this screen: one chosen in the reader for this screen size counts.
  const size = sizeFor(deviceWidth()), layouts = layoutsOf(settings), own = size === "phone" ? "auto" : layouts[size].look;
  const look = own === "auto" ? settings.look : own;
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
            <button key={v} type="button" aria-pressed={look === v} onClick={() => saveSettings({ look: v, ...(Object.values(layouts).some((x) => x.look !== "auto") && { layouts: withoutOwn(layouts, "look") }) })}>{l}</button>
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

function Backup() {
  const [busy, setBusy] = useState<string | null>(null);
  const last = useLastExport();
  const backupFile = useRef<HTMLInputElement>(null);
  // Said only when there are such files, before anybody relies on the backup.
  const { files, bytes } = useLive(() => filesSize().catch(() => ({ files: 0, bytes: 0 })), [], { files: 0, bytes: 0 });
  // The look a backup came with, when it differs from one chosen here: the offer stays until it is answered.
  const [look, setLook] = useState<SettingsT | null>(null);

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
  const importBackup = (file: File) => run("backup", async () => {
    setLook(null);
    const r = await importAll(file);
    const more = [
      r.inTrash ? `${plural(r.inTrash, "item")} in the file ${r.inTrash === 1 ? "is" : "are"} in Trash here: bring ${r.inTrash === 1 ? "it" : "them"} back in Recovery.` : "",
      r.needFile ? `${plural(r.needFile, "item")} ${r.needFile === 1 ? "has" : "have"} pictures that are only in the original file: add that file again to see them.` : "",
      r.warning || "",
    ].filter(Boolean);
    toast([`Imported ${counted(r)}${more.length ? "." : ""}`, ...more].join(" "), more.length > 0);
    setLook(r.look ?? null);
  });
  const useThatLook = () => run("look", async () => { await takeLook(look!); setLook(null); toast("The look from the backup is on"); });

  return (
    <Section id="backup" title="Back up and restore" lead="Sync also shares edits and deletions. Download a separate backup regularly to protect your library.">
      <div className="set-row">
        <div><b>Everything</b><p className="muted">Articles, highlights, notes, folders and settings in one file, the one complete copy that can be put back. Last full backup: {ago(last)}.</p>
          {files > 0 && <p className="muted">{count(files, "original file")} ({size(bytes)}) {files === 1 ? "isn’t" : "aren’t"} in it. Keep your own copies: larger pictures come from them.</p>}</div>
        <button className="btn primary" type="button" onClick={exportJson} disabled={!!busy}><Icon name="download" />{busy === "json" ? "Preparing…" : "Export everything (JSON)"}</button>
      </div>
      <div className="set-row">
        <div><b>Notes only</b><p className="muted">Readable anywhere, but not a full backup. Voice recordings aren’t in either file; download their audio from Recovery.</p></div>
        <button className="btn" type="button" onClick={exportMd} disabled={!!busy}><Icon name="note" />{busy === "md" ? "Preparing…" : "Export notes (Markdown)"}</button>
      </div>
      <Everything />
      <div className="set-row">
        <div><b>Take it elsewhere</b><p className="muted">Highlights, notes, flashcards and actions for Obsidian, Notion, Anki, your calendar and more.</p></div>
        <TakeButton scope={{}} />
      </div>
      <div className="set-row">
        <div><b>Bring a backup in</b><p className="muted">Importing merges: nothing is deleted, and where an item exists in both, the newer copy wins. The file from the first prototype (“Export for the new app”) can be opened here too.</p></div>
        <button className="btn" type="button" onClick={() => backupFile.current?.click()} disabled={!!busy}><Icon name="upload" />{busy === "backup" ? "Importing…" : "Import a backup"}</button>
      </div>
      {look && (
        <div className="set-row" role="status">
          <div><b>Your look was kept</b><p className="muted">The backup has another look. Where you had chosen your own here, yours stayed.</p></div>
          <button className="btn" type="button" onClick={useThatLook} disabled={!!busy}>Use the look from the backup</button>
        </div>
      )}
      <div className="set-row">
        <div><b>Something twice?</b><p className="muted">See what is in your library more than once, and keep the one you want.</p></div>
        <a className="btn" href="#/library?doubles=1"><Icon name="copy" />Look for doubles</a>
      </div>
      <div className="set-row">
        <div><b>Something missing?</b><p className="muted">Deleted items, earlier versions of notes, and automatic snapshots of the library.</p></div>
        <a className="btn" href="#/recovery"><Icon name="history" />Open Recovery</a>
      </div>
      <input ref={backupFile} type="file" accept="application/json,.json" hidden aria-label="Backup file"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importBackup(f); }} />
    </Section>
  );
}

/** What goes with the library and what stays. A test holds it against the settings that are shared. */
export const SYNCED = "Your goal, practice plan, passages to see again, what you find hard, colour names, your saved questions, the language you translate into, looking up words, the paid voice and how much the AI may see sync too. The look, the AI switch, backups, original files, voice recordings and version history stay on this device.";

function SyncSettings() {
  const local = isLocalReader();
  const { enabled, busy, error, warning, last } = useSyncStatus();
  const online = useOnline();
  const [leaving, setLeaving] = useState(false);
  async function leave() {
    setLeaving(true);
    try { await signOut(); }
    catch { setLeaving(false); toast("Still signed in. Check your connection and try again.", true); }
  }
  return <Section id="devices" title="Sync your library" lead="Use the same items, highlights, notes, flashcards and actions on all your devices, and read on where you stopped.">
    {local && <p className="muted">To sync from localhost, configure your deployed address with setup:hosted and restart the local server. Turn on sync here first, then sign in on your phone and turn it on there.</p>}
    <div className="set-row"><div><b>Automatic sync</b>
      <p role="status" className="muted">{!enabled ? "Off · Saved in this browser" : !online ? "Offline · Syncs when you’re connected" : busy ? "Syncing…" : error ? "Waiting to retry" : last ? "Last synced " + new Date(last).toLocaleString() : "Waiting for first sync"}</p></div>
      <button type="button" className={enabled ? "btn" : "btn primary"} onClick={() => setAutoSync(!enabled)}>{enabled ? "Turn off sync" : "Turn on sync"}</button>
    </div>
    <p className="muted">Turning this on joins the items here, Trash included, with the library on your server. Changes sync while Paperdesk is open and when you reconnect. {SYNCED}</p>
    {enabled && <button type="button" className="btn" disabled={busy} onClick={() => void syncNow()}>Sync now</button>}
    {error && <p role="alert" className="status err">{error}</p>}
    <TooLong />
    {warning && <p role="status">{warning} <a href="#/recovery">Open Recovery</a></p>}
    {!local && <div className="set-row"><div><b>Private library</b>
      <p className="muted">Sign in with the same password on your other devices. Signing out closes this browser’s session. Offline copies stay in this browser.</p></div>
      <button className="btn" disabled={leaving} onClick={() => void leave()}>{leaving ? "Signing out…" : "Sign out"}</button></div>}
    <p className="muted small">Turning off sync keeps both copies. Use <a href="#/settings?section=backup">Backup and storage</a> for a separate export.</p>
  </Section>;
}
