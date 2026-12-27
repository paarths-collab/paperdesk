// Settings → Capture → "Connect other apps": one folded line for whoever doesn't care. Everything inside is off until
// switched on, and each part says in one line what then lives on the server.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { connectApi, readNote, sendOut, writeNote, type Choice as FeedChoice } from "../../lib/connect";
import { expectLetters } from "../../lib/inbox";
import { MEANINGS } from "../../lib/meanings";
import { messageFor } from "../errors";
import { toast } from "../toast";
import { CopyLine } from "./CopyLine";
import { Section } from "./parts";
import { Recipes } from "./ConnectRecipes";
import "../letters.css";
import "./connect.css";

interface Hook { id: string; type: string; label: string; events: string[]; log: { at: number; event: string; status: number; tries: number }[] }
interface Overview {
  available: boolean; secrets?: boolean;
  keys?: { id: string; label: string; used: number }[];
  feed?: { choice: FeedChoice; used: number } | null;
  hooks?: Hook[];
  telegram?: { id: string; bot: string; paired: boolean; code: string } | null;
  discord?: { paired: boolean; code: string } | null;
}

const EVENTS: [string, string][] = [["highlight.created", "A new highlight"], ["item.saved", "Something saved"], ["item.finished", "Something finished"], ["task.created", "A new action"], ["task.done", "An action done"], ["day.review", "Flashcards waiting, once a day"]];
const failed = (e: unknown) => toast(messageFor(e), true);
const day = (at: number) => new Date(at).toLocaleDateString("en-GB");

const Part = ({ title, about, children }: { title: string; about: string; children: ReactNode }) => (
  <details className="con-part"><summary><b>{title}</b> <span className="muted">{about}</span></summary><div className="con-body">{children}</div></details>
);

/** Starts watching from now, so that what is already in the library isn't sent. */
const watch = () => { if (!readNote().events) writeNote({ events: { since: Date.now() } }); };

function Events({ chosen, onChange }: { chosen: string[]; onChange(v: string[]): void }) {
  return (
    <fieldset className="con-events">
      <legend>What to send</legend>
      {EVENTS.map(([id, label]) => <label key={id}><input type="checkbox" checked={chosen.includes(id)} onChange={(e) => onChange(e.target.checked ? [...chosen, id] : chosen.filter((x) => x !== id))} />{label}</label>)}
    </fieldset>
  );
}

function Keys({ all, reload }: { all: Overview; reload(): void }) {
  const [label, setLabel] = useState(""), [made, setMade] = useState("");
  const make = async (e: FormEvent) => {
    e.preventDefault();
    try { setMade((await connectApi<{ key: string }>("/key", "POST", { label: label.trim() || "My key" })).key); setLabel(""); reload(); void expectLetters(); } catch (err) { failed(err); }
  };
  return (
    <>
      <p className="muted small">What you send waits on your server until a device takes it in. The server keeps only a fingerprint of each key.</p>
      <CopyLine text={`${location.origin}/api/in`} what="Address" />
      {made && <div role="status"><p><b>Your new key.</b> Copy it now: it isn’t shown again.</p><CopyLine text={made} what="Key" /></div>}
      <ul className="con-list">
        {all.keys!.map((k) => (
          <li key={k.id}><span><b>{k.label}</b> <span className="muted">{k.used ? `Last used ${day(k.used)}` : "Not used yet"}</span></span>
            <button type="button" className="btn sm" onClick={() => { if (confirm(`Withdraw the key “${k.label}”? Whatever uses it stops working at once.`)) void connectApi(`/key?id=${k.id}`, "DELETE").then(reload, failed); }}>Withdraw</button></li>
        ))}
      </ul>
      {all.keys!.length < 5 && <form className="con-form" onSubmit={make}><input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="Name, such as Shortcuts" aria-label="Name for the new key" /><button type="submit" className="btn primary">Make a key</button></form>}
    </>
  );
}

function Feed({ all, reload }: { all: Overview; reload(): void }) {
  const [choice, setChoice] = useState<FeedChoice>(all.feed?.choice ?? { by: "all", value: "" });
  const note = readNote().feed, address = note?.key ? `${location.origin}/api/out/${note.key}.xml` : "";
  const make = async () => {
    if (all.feed && !confirm("Make a new address? The old one stops working at once.")) return;
    try {
      const { key } = await connectApi<{ key: string }>("/feed", "POST", { choice, home: location.origin });
      writeNote({ feed: { choice, key, sent: "" } });
      await sendOut();
      reload();
    } catch (e) { failed(e); }
  };
  const change = (next: FeedChoice) => { setChoice(next); if (note) writeNote({ feed: { ...note, choice: next, sent: "" } }); };
  const off = () => void connectApi("/feed", "DELETE").then(() => { writeNote({ feed: undefined }); reload(); }, failed);
  return (
    <>
      <p className="muted small">The newest 100 highlights you choose here are kept on your server. This device sends them while Paperdesk is open.</p>
      <div className="con-form">
        <label>Which <select value={choice.by} onChange={(e) => change({ by: e.target.value as FeedChoice["by"], value: e.target.value === "meaning" ? "important" : "" })}><option value="all">All highlights</option><option value="meaning">One meaning</option><option value="tag">One tag</option></select></label>
        {choice.by === "meaning" && <select aria-label="Meaning" value={choice.value} onChange={(e) => change({ by: "meaning", value: e.target.value })}>{MEANINGS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>}
        {choice.by === "tag" && <input aria-label="Tag" value={choice.value} onChange={(e) => change({ by: "tag", value: e.target.value })} />}
      </div>
      {address && all.feed && <><p><b>Anyone who has this address can read the feed.</b> Treat it like a password.</p><CopyLine text={address} what="Feed address" /></>}
      {!address && all.feed && <p className="muted">A feed is on, set up on another device. A new address replaces it.</p>}
      <div className="letter-acts">
        <button type="button" className="btn primary" onClick={() => void make()}>{all.feed ? "New address" : "Make the feed"}</button>
        {all.feed && <button type="button" className="btn" onClick={off}>Switch off</button>}
      </div>
    </>
  );
}

function Messages({ all, reload }: { all: Overview; reload(): void }) {
  const [type, setType] = useState("webhook"), [url, setUrl] = useState(""), [events, setEvents] = useState(["highlight.created"]), [secret, setSecret] = useState("");
  const add = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const made = await connectApi<{ secret: string }>("/hook", "POST", { type, url, events });
      watch(); setSecret(made.secret); setUrl(""); reload();
    } catch (err) { failed(err); }
  };
  if (!all.secrets) return <p className="muted">Whoever runs your server needs to set <code>READER_SECRETS_KEY</code> first.</p>;
  const test = (id: string) => void connectApi<{ status: number }>("/test", "POST", { id }).then((r) => { toast(r.status >= 200 && r.status < 300 ? "The test arrived" : r.status ? `The other side answered ${r.status}` : "No answer from there", !(r.status >= 200 && r.status < 300)); reload(); }, failed);
  return (
    <>
      <p className="muted small">Your server keeps the address and sends a message while this device has Paperdesk open. Secrets and tokens are never shown again.</p>
      <ul className="con-list">
        {all.hooks!.filter((h) => h.type !== "telegram").map((h) => (
          <li key={h.id}>
            <span><b>{h.label}</b> <span className="muted">{h.events.length === 1 ? "1 kind" : `${h.events.length} kinds`}</span></span>
            <span className="letter-acts"><button type="button" className="btn sm" onClick={() => test(h.id)}>Send a test</button><button type="button" className="btn sm" onClick={() => void connectApi(`/hook?id=${h.id}`, "DELETE").then(reload, failed)}>Delete</button></span>
            {h.log.length > 0 && <details><summary>Last results</summary><ul>{h.log.map((l, i) => <li key={i}>{new Date(l.at).toLocaleString("en-GB")}: {l.event}, {l.status ? `answer ${l.status}` : "no answer"}{l.tries > 1 ? ` after ${l.tries} tries` : ""}</li>)}</ul></details>}
          </li>
        ))}
      </ul>
      {secret && <div role="status"><p><b>Signing secret.</b> Copy it now if you want to check signatures: it isn’t shown again.</p><CopyLine text={secret} what="Secret" /></div>}
      <form onSubmit={add}>
        <div className="con-form">
          <label>To <select value={type} onChange={(e) => setType(e.target.value)}><option value="webhook">A web address (n8n, Zapier, your own)</option><option value="discord">A Discord channel</option></select></label>
          <input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" aria-label="Address to send to" />
        </div>
        <Events chosen={events} onChange={setEvents} />
        <button type="submit" className="btn primary">Add</button>
      </form>
    </>
  );
}

function Telegram({ all, reload }: { all: Overview; reload(): void }) {
  const [token, setToken] = useState(""), [events, setEvents] = useState<string[]>([]);
  const t = all.telegram;
  if (!all.secrets) return <p className="muted">Whoever runs your server needs to set <code>READER_SECRETS_KEY</code> first.</p>;
  const connect = async (e: FormEvent) => {
    e.preventDefault();
    try { await connectApi("/telegram", "POST", { token: token.trim(), origin: location.origin, events }); setToken(""); if (events.length) watch(); void expectLetters(); reload(); } catch (err) { failed(err); }
  };
  if (t) return (
    <>
      {t.paired ? <p>Connected to @{t.bot}. Send it a link, some words or a book.</p> : <p>Open @{t.bot} in Telegram and send it <strong className="con-code">{t.code}</strong>. Then <button type="button" className="linkish" onClick={reload}>check again</button>.</p>}
      <button type="button" className="btn" onClick={() => void connectApi("/telegram", "DELETE").then(reload, failed)}>Disconnect Telegram</button>
    </>
  );
  return (
    <form onSubmit={connect}>
      <p className="muted small">In Telegram, ask @BotFather for a new bot (free) and paste its token. Your server keeps it, locked.</p>
      <input type="password" autoComplete="off" required value={token} onChange={(e) => setToken(e.target.value)} aria-label="Bot token" placeholder="Bot token" />
      <p className="muted small">The bot can also send things to you:</p>
      <Events chosen={events} onChange={setEvents} />
      <button type="submit" className="btn primary">Connect</button>
    </form>
  );
}

function Discord({ all, reload }: { all: Overview; reload(): void }) {
  const [v, setV] = useState({ applicationId: "", publicKey: "", botToken: "" }), [url, setUrl] = useState("");
  const d = all.discord;
  const connect = async (e: FormEvent) => {
    e.preventDefault();
    try { setUrl((await connectApi<{ url: string }>("/discord", "POST", { ...v, origin: location.origin })).url); setV({ applicationId: "", publicKey: "", botToken: "" }); void expectLetters(); reload(); } catch (err) { failed(err); }
  };
  const field = (key: keyof typeof v, label: string) => <input required autoComplete="off" type={key === "botToken" ? "password" : "text"} value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value.trim() })} aria-label={label} placeholder={label} />;
  if (d) return (
    <>
      {url && <><p>Paste this into <b>Interactions Endpoint URL</b> on your application’s General Information page, and save:</p><CopyLine text={url} what="Endpoint address" /></>}
      {d.paired ? <p>Connected. Use /save, or right-click a message, Apps, Save to Paperdesk.</p> : <p>Then add the application to your account and run <strong className="con-code">/save {d.code}</strong>.</p>}
      <button type="button" className="btn" onClick={() => void connectApi("/discord", "DELETE").then(reload, failed)}>Disconnect Discord</button>
    </>
  );
  return (
    <form onSubmit={connect}>
      <p className="muted small">Make an application of your own at discord.com/developers (free). The bot token is used once, to add the commands, and not kept.</p>
      <div className="con-form col">{field("applicationId", "Application ID")}{field("publicKey", "Public key")}{field("botToken", "Bot token")}</div>
      <button type="submit" className="btn primary">Connect</button>
    </form>
  );
}

function Inside() {
  const [all, setAll] = useState<Overview | null>(null), [error, setError] = useState("");
  const reload = () => void connectApi<Overview>().then((o) => { setAll(o); setError(""); }, (e) => setError(messageFor(e)));
  useEffect(reload, []);
  const forget = () => {
    if (!confirm("Delete what the server holds for other apps? Keys, the feed, messages, Telegram and Discord stop at once.")) return;
    void connectApi("", "DELETE").then(() => { writeNote({ feed: undefined, events: undefined }); reload(); }, failed);
  };
  return (
    <>
      {error && <p className="status err" role="alert">{error} <button type="button" className="linkish" onClick={reload}>Try again</button></p>}
      {all && !all.available && <p className="muted">Sending things in and out needs a Paperdesk server. The ways below that need none still work.</p>}
      {all?.available && (
        <>
          <p className="muted small">Nothing from items you keep away from AI is sent out, by the feed or by messages.</p>
          <Part title="Send things to Paperdesk" about="From Shortcuts, n8n, Zapier or your own tools."><Keys all={all} reload={reload} /></Part>
          <Part title="A feed of your highlights" about="For feed readers, Zapier and n8n."><Feed all={all} reload={reload} /></Part>
          <Part title="Messages to another service" about="When you highlight, save or finish."><Messages all={all} reload={reload} /></Part>
          <Part title="Telegram" about="Forward articles and books to your library."><Telegram all={all} reload={reload} /></Part>
          <Part title="Discord" about="Save what is shared there."><Discord all={all} reload={reload} /></Part>
        </>
      )}
      <Recipes />
      {all?.available && <button type="button" className="btn ghost" onClick={forget}>Delete what the server holds</button>}
    </>
  );
}

export function ConnectSection({ active = true }: { active?: boolean }) {
  const [open, setOpen] = useState(() => active && /section=connect/.test(location.hash));
  return (
    <Section id="connect" title="Other apps">
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="con-first">Connect other apps</summary>
        {open && active && <Inside />}
      </details>
    </Section>
  );
}
