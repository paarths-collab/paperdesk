// Settings → Capture: newsletters by email. Without a mail service it says what it would need and offers the file way.
import { useEffect, useState, type FormEvent } from "react";
import { expectLetters } from "../../lib/inbox";
import { addresses, deleteAddress, makeAddress, switchAddress, type Address, type Box } from "../../lib/mail/addresses";
import { messageFor } from "../errors";
import { hrefFor } from "../router";
import { toast } from "../toast";
import { CopyLine } from "./CopyLine";
import { Section, Switch } from "./parts";
import "../letters.css";

const failed = (e: unknown) => toast(messageFor(e), true);

export function LettersSection({ active = true }: { active?: boolean }) {
  const [box, setBox] = useState<Box | null>(null), [label, setLabel] = useState(""), [busy, setBusy] = useState(false);
  const load = () => addresses().then(setBox);
  useEffect(() => { if (active) void load(); }, [active]);

  async function make(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { await makeAddress(label.trim() || "Newsletters"); setLabel(""); await load(); void expectLetters(); } catch (err) { failed(err); }
    setBusy(false);
  }
  const change = (work: Promise<unknown>) => void work.then(load, failed);
  const remove = (a: Address) => { if (confirm(`Delete the address for “${a.label}”? Letters sent to it will be refused, and any still waiting on the server are deleted.`)) change(deleteAddress(a.id)); };

  return (
    <Section id="letters" title="Newsletters by email" lead="Read newsletters here instead of in your inbox.">
      {box && !box.available && (
        <>
          <p className="muted">An address of your own needs a mail service connected to your Paperdesk server, which whoever runs it sets up once. Without one, save a letter from your mail app as a file (.eml) and add it like any other file.</p>
          <p><a className="btn" href={hrefFor.add("file")}>Add a saved letter</a> <a className="btn" href={hrefFor.letters()}>Open Letters</a></p>
        </>
      )}
      {box?.available && (
        <>
          <ul className="addr-list">
            {box.addresses.map((a) => (
              <li key={a.id}>
                <div className="set-row">
                  <div><b>{a.label}</b><p className="muted">{a.off ? "Off. Letters to it are refused." : a.used ? `Last letter ${new Date(a.used).toLocaleDateString("en-GB")}` : "No letter yet"}</p></div>
                  <Switch name={`Receive at ${a.label}`} on={!a.off} onChange={(on) => change(switchAddress(a.id, !on))} />
                </div>
                <CopyLine text={a.address} what="Address" />
                <button type="button" className="btn ghost sm" onClick={() => remove(a)}>Delete</button>
              </li>
            ))}
          </ul>
          <form className="set-row" onSubmit={make}>
            <input value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="Name, such as the newsletter’s" aria-label="Name for the new address" />
            <button type="submit" className="btn primary" disabled={busy}>Make an address</button>
          </form>
          <details className="adv"><summary>Subscribe with it</summary>
            <p>Copy the address and give it where the newsletter asks for your email. The first letter waits under Letters: there you can confirm and let the sender in.</p>
          </details>
          <details className="adv"><summary>Forward from Gmail</summary>
            <ol className="steps">
              <li>In Gmail on a computer, open <b>Settings</b>, <b>See all settings</b>, then <b>Forwarding and POP/IMAP</b>.</li>
              <li>Press <b>Add a forwarding address</b> and paste the address.</li>
              <li>Gmail sends a confirmation number. Open <a href={hrefFor.letters()}>Letters</a>: it is shown large. Type it into Gmail.</li>
              <li>To forward only newsletters, make a filter in Gmail with <b>Forward it to</b>.</li>
            </ol>
          </details>
          <p><a className="btn" href={hrefFor.letters()}>Open Letters</a></p>
          <p className="muted small">Unlike the rest of Paperdesk, these letters pass through a mail service and your server before they reach your device. The server deletes each one once a device has it, or after 30 days.</p>
        </>
      )}
    </Section>
  );
}
