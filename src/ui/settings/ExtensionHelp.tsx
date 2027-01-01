// How to get the browser extension (extension/) until it is in the browsers' own stores, and whether it is here.
import { useEffect, useState } from "react";
import { commands, version as newest } from "../../../extension/manifest.json";
import { downloadBlob } from "../download";
import { Icon } from "../icons";
import { toast } from "../toast";
import { CopyLine } from "./CopyLine";
import { Choice } from "./parts";

/** The version of the extension in this browser, or "". Its script on this page answers (extension/bridge.js); it also calls by itself when it arrives later. */
export function useExtension(): string {
  const [version, setVersion] = useState("");
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (e.source === window && e.origin === location.origin && e.data?.type === "paperdesk-extension") setVersion(String(e.data.version).slice(0, 20));
    };
    window.addEventListener("message", hear);
    window.postMessage({ type: "paperdesk-extension?" }, location.origin);
    return () => window.removeEventListener("message", hear);
  }, []);
  return version;
}

/** Is `a` older than `b`? "1.9.0" comes before "1.10.0". */
export function older(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  const at = y.findIndex((n, i) => n !== (x[i] ?? 0));
  return at >= 0 && (x[at] ?? 0) < y[at];
}

const ZIP = "/extension/paperdesk-extension.zip";
async function download() {
  try {
    const answer = await fetch(ZIP);
    // A server that doesn't have the file may answer with the app's own page.
    if (!answer.ok || /text\/html/.test(answer.headers.get("content-type") || "")) throw new Error("not there");
    downloadBlob(await answer.blob(), "paperdesk-extension.zip");
  } catch {
    toast("The extension couldn’t be downloaded. Check your connection and try again.", true);
  }
}
const Download = () => <button type="button" className="btn primary" onClick={() => void download()}><Icon name="download" />Download the extension</button>;

type Browser = "chrome" | "firefox";
/** Edge and Brave call the same page by their own name. */
const pageName = () => (/\bEdg\//.test(navigator.userAgent) ? "edge" : "brave" in navigator ? "brave" : "chrome");

const onFirefox = () => /Firefox\//.test(navigator.userAgent);
const onMac = () => /Macintosh/.test(navigator.userAgent);
/** The shortcut the extension asks for, as the person's keyboard names the keys. */
const shortcut = () => commands._execute_action.suggested_key.default.replace("Alt", onMac() ? "Option" : "Alt");

const Unpack = () => (/Windows/.test(navigator.userAgent) ? <>Right-click the file and choose <b>Extract All</b>.</>
  : onMac() ? <>Double-click the file. It becomes a folder.</>
  : <>Unpack the file into a folder.</>);
/** Both browsers end here, on this page. */
const Connect = () => <li>Press the new button, then <b>Use this Paperdesk</b>, then <b>Allow</b>.</li>;

function ChromeSteps() {
  return (
    <ol className="steps">
      <li><Download /></li>
      <li><Unpack /> Keep that folder: the browser needs it to stay where it is.</li>
      <li>Open a new tab and go to<CopyLine text={`${pageName()}://extensions`} what="Address" /></li>
      <li>Turn on <b>Developer mode</b>{pageName() !== "edge" && ", at the top right"}.</li>
      <li>Press <b>Load unpacked</b> and choose the folder.</li>
      <li>Come back to this page. In the browser’s toolbar, press the puzzle piece, then the pin beside <b>Save to Paperdesk</b>.</li>
      <Connect />
    </ol>
  );
}
function FirefoxSteps() {
  return (
    <>
      <ol className="steps">
        <li><Download /></li>
        <li>Open a new tab and go to<CopyLine text="about:debugging#/runtime/this-firefox" what="Address" /></li>
        <li>Press <b>Load Temporary Add-on…</b> and choose the file.</li>
        <li>Come back to this page. In the browser’s toolbar, press the puzzle piece, then the three dots beside <b>Save to Paperdesk</b>, then <b>Pin to Toolbar</b>.</li>
        <Connect />
      </ol>
      <p className="muted small">Firefox forgets it when you close Firefox, until it is in Firefox’s own store. The bookmark button below stays.</p>
    </>
  );
}

/** Without a store nothing updates it by itself. (Firefox takes the new one the way it took the old one.) */
function NewVersion() {
  return (
    <>
      <p className="warn-note">There is a newer version of the extension.</p>
      {onFirefox() ? <FirefoxSteps /> : (
        <ol className="steps">
          <li><Download /></li>
          <li>Unpack it into the same folder as before.</li>
          <li>Open a new tab and go to<CopyLine text={`${pageName()}://extensions`} what="Address" /></li>
          <li>Press the round arrow on <b>Save to Paperdesk</b>, then reload this page.</li>
        </ol>
      )}
    </>
  );
}

function Steps() {
  const [browser, setBrowser] = useState<Browser>(() => (onFirefox() ? "firefox" : "chrome"));
  return (
    <>
      <Choice name="Your browser" value={browser} options={[["chrome", "Chrome, Edge or Brave"], ["firefox", "Firefox"]]} onPick={setBrowser} />
      {browser === "firefox" ? <FirefoxSteps /> : <ChromeSteps />}
    </>
  );
}

export function ExtensionHelp({ installed }: { installed: string }) {
  if (!installed) {
    return (
      <>
        <p>It saves an article for later while you stay on the page, or opens it here to read, to hear, or one sentence at a time.</p>
        <Steps />
        <p className="muted small">It can read a page only when you press its button, and hands it only to your Paperdesk.</p>
      </>
    );
  }
  return (
    <>
      <p>On an article, press the Paperdesk button in your browser’s toolbar, or <b>{shortcut()}</b>. To save a link without opening it, right-click it and choose <b>Save link to Paperdesk</b>.</p>
      {older(installed, newest) ? <NewVersion /> : <details className="adv"><summary>How to install it</summary><Steps /></details>}
    </>
  );
}
