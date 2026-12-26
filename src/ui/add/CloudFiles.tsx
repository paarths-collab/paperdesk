// Under "Upload a file": where Google Drive and Dropbox files are to be found, and, once the owner has set them up,
// the buttons that choose from them directly. The pages that do the choosing are pages of their own (public/pick).
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/workspace";
import { Icon } from "../icons";
import "./cloud.css";

type Device = "iphone" | "android" | "computer" | "chromebook";

export function deviceOf(agent = navigator.userAgent, touches = navigator.maxTouchPoints): Device {
  if (/iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && touches > 1)) return "iphone";
  return /Android/.test(agent) ? "android" : /CrOS/.test(agent) ? "chromebook" : "computer";
}

const HELP: Record<Device, { name: string; steps: string[] }> = {
  iphone: { name: "iPhone or iPad", steps: ["Install the Google Drive or Dropbox app and sign in.", "Open the Files app, tap Browse, then ⋯ and Edit, and switch it on.", "Choose a file here again, and pick it under Locations."] },
  android: { name: "Android", steps: ["Install the Google Drive or Dropbox app and sign in.", "In the file window, open the menu at the top left to find it.", "Google Docs can’t be picked: in Docs, choose ⋮, then Download, and pick the downloaded file."] },
  computer: { name: "Computer", steps: ["Install Google Drive for desktop or the Dropbox app.", "Its folder then shows at the side of the file window.", "A .gdoc file is only a shortcut: download the document as Word or EPUB, or paste its link."] },
  chromebook: { name: "Chromebook", steps: ["Google Drive is already in the file window.", "For other services, open the Files app and choose More, then Services.", "Download Google Docs as Word or EPUB first."] },
};

const Steps = ({ of }: { of: Device }) => <ol>{HELP[of].steps.map((s) => <li key={s}>{s}</li>)}</ol>;

const random = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** The address that lets the person choose in Google's own window. What proves the answer is ours stays in this tab. */
export async function driveAddress(client: string, origin = location.origin): Promise<string> {
  let kept: { state: string; verifier: string } | null = null;
  try { kept = JSON.parse(sessionStorage.getItem("paperdesk-drive") ?? "null"); } catch { /* made again */ }
  const { state, verifier } = kept ?? { state: random(), verifier: random() };
  sessionStorage.setItem("paperdesk-drive", JSON.stringify({ state, verifier }));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: client, redirect_uri: `${origin}/pick/google.html`, response_type: "code", scope: "https://www.googleapis.com/auth/drive.file",
    state, code_challenge: btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), code_challenge_method: "S256",
    prompt: "consent", trigger_onepick: "true", allow_multiple: "true",
  });
}

export function CloudFiles({ visible }: { visible: boolean }) {
  const [keys, setKeys] = useState<{ dropbox: string | null; drive: string }>({ dropbox: null, drive: "" });
  const here = deviceOf();
  // Asked once, when the tab is first looked at. Without a server, or without keys, there are simply no buttons.
  const [seen, setSeen] = useState(visible);
  if (visible && !seen) setSeen(true);
  useEffect(() => {
    if (!seen) return;
    let gone = false;
    void (async () => {
      const answer = await apiFetch("/api/import/config");
      if (!answer.ok) return;
      const found = await answer.json() as { dropbox?: string | null; google?: string | null };
      const drive = found.google ? await driveAddress(found.google) : "";
      if (!gone) setKeys({ dropbox: found.dropbox || null, drive });
    })().catch(() => {});
    return () => { gone = true; };
  }, [seen]);

  return (
    <div className="cloud">
      <p className="note">This opens your device’s own file window. Google Drive and Dropbox appear there if their app is on this device.</p>
      {(keys.dropbox || keys.drive) && (
        <div className="row">
          {keys.drive && <a className="btn" href={keys.drive}><Icon name="external" />Choose from Google Drive</a>}
          {keys.dropbox && <button className="btn" type="button" onClick={() => window.open("/pick/dropbox.html", "paperdesk-pick", "width=480,height=640")}><Icon name="external" />Choose from Dropbox</button>}
        </div>
      )}
      {keys.dropbox && <p className="note">“Choose from Dropbox” runs Dropbox’s own code on a page at Paperdesk’s address. While it is there, that code could read your library on this device. Use it only if you trust Dropbox with that; choosing the file in your device’s file window avoids it.</p>}
      <details className="adv">
        <summary>My file isn’t showing</summary>
        <Steps of={here} />
        <p className="note">A file kept only online needs a connection, and can take a while.{keys.drive ? " If Google refuses to sign you in here, open Paperdesk in your usual browser." : ""}</p>
        <details className="adv">
          <summary>Other devices</summary>
          {(Object.keys(HELP) as Device[]).filter((d) => d !== here).map((d) => <div key={d}><h3>{HELP[d].name}</h3><Steps of={d} /></div>)}
        </details>
      </details>
    </div>
  );
}
