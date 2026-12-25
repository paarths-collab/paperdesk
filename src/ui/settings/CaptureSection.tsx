// Settings → Capture: the ways to save the page you're looking at. Each stays closed until it is wanted, and the
// ones for this kind of device come first.
import { useEffect, useRef, type ReactNode } from "react";
import { isLocalReader } from "../../lib/workspace";
import { bookmarkletCode, SHORTCUT_SCRIPT } from "../capture-logic";
import { Icon } from "../icons";
import { hrefFor } from "../router";
import { toast } from "../toast";
import { copy, CopyLine } from "./CopyLine";
import { ExtensionHelp, useExtension } from "./ExtensionHelp";
import { Section } from "./parts";
import "../capture/capture.css";

/** One way to capture: its name and what it is for, and the steps when it is opened. */
function Way({ title, about, badge, children }: { title: string; about: string; badge?: string; children: ReactNode }) {
  return (
    <details className="cap-way">
      <summary>
        <span><span className="cap-name"><b>{title}</b>{badge && <span className="cap-badge"><Icon name="check" />{badge}</span>}</span><span className="muted">{about}</span></span>
      </summary>
      <div className="cap-steps">{children}</div>
    </details>
  );
}

const Sync = () => <a href={hrefFor.settings("devices")}>Sync</a>;

function Bookmarklet() {
  const link = useRef<HTMLAnchorElement>(null);
  const code = bookmarkletCode(typeof location !== "undefined" ? location.origin : "");
  // React refuses javascript: links, so the bookmarklet's address is set by hand.
  useEffect(() => { link.current?.setAttribute("href", code); }, [code]);
  return (
    <>
      <ol className="steps">
        <li>Show your browser’s bookmarks bar.</li>
        <li>Drag this button onto it: <a ref={link} className="btn bookmarklet" onClick={(e) => { e.preventDefault(); toast("Drag it to your bookmarks bar instead of clicking it here"); }} draggable>Save to Paperdesk</a></li>
        <li>On an article, click <b>Save to Paperdesk</b> in the bookmarks bar. Paperdesk opens in a new window with the article ready to save.</li>
      </ol>
      <p className="muted small">Can’t drag? <button className="linkish" type="button" onClick={() => copy(code, "Bookmarklet")}>Copy the bookmarklet</button>, add any bookmark, and paste it as the bookmark’s address. If a site won’t let Paperdesk open a window, the page is copied instead; then press Paste captured page in Paperdesk’s Capture screen.</p>
    </>
  );
}

function Iphone() {
  return (
    <>
      <p className="muted">Set it up once, in about three minutes.</p>
      <ol className="steps">
        <li>Open Apple’s <b>Shortcuts</b> app and press <b>+</b>. Name it <b>Save to Paperdesk</b>.</li>
        <li>Press <b>ⓘ</b> and turn on <b>Show in Share Sheet</b>. In the first step, let it receive only <b>Safari web pages</b>.</li>
        <li>Add the action <b>Run JavaScript on Web Page</b>. Replace what is in it with this:<CopyLine text={SHORTCUT_SCRIPT} what="Script" /></li>
        <li>Add the action <b>Copy to Clipboard</b>.</li>
        <li>Add the action <b>Open URLs</b> with this address:<CopyLine text={`${location.origin}/#/capture?from=clipboard`} what="Address" /></li>
        <li>In the Settings app, find <b>Shortcuts</b>, then <b>Advanced</b>, and turn on <b>Allow Running Scripts</b>.</li>
      </ol>
      <p>From then on: in Safari, press <b>Share</b>, then <b>Save to Paperdesk</b>, then <b>Paste captured page</b>.</p>
      <p className="muted small">This saves in Safari. If you open Paperdesk from your Home Screen, turn on <Sync /> to see it there too.</p>
    </>
  );
}

function Android() {
  return (
    <>
      <ol className="steps">
        <li>Open Paperdesk in Chrome on your phone. In the <b>⋮</b> menu, press <b>Add to Home screen</b>, then <b>Install</b>.</li>
        <li>In any app, press <b>Share</b> and choose <b>Paperdesk</b>.</li>
        <li>Choose what to do with it: keep it for later, read it now, or listen.</li>
      </ol>
      <p className="muted small">Press and hold the Paperdesk icon to go straight to what you were reading.</p>
    </>
  );
}

/** iPads say they are Macs, but no Mac has a touch screen. */
const device = () => (/Android/.test(navigator.userAgent) ? "android" : /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? "iphone" : "computer");

export function CaptureSection() {
  const version = useExtension(), here = device();
  const iphone = <Way key="iphone" title="iPhone and iPad" about="A shortcut in Safari’s Share menu."><Iphone /></Way>;
  const android = <Way key="android" title="Android" about="Paperdesk in the Share menu of your other apps."><Android /></Way>;
  const computer = (
    <div className="cap-ways" key="computer">
      <h3>On a computer</h3>
      <Way title="Browser extension" about="One press saves the page you’re on. For Chrome, Edge, Brave and Firefox." badge={version ? "Installed" : ""}><ExtensionHelp installed={version} /></Way>
      <Way title="Bookmark button" about="Nothing to install. Shows you the page before it is saved."><Bookmarklet /></Way>
    </div>
  );
  const phone = (
    <div className="cap-ways" key="phone">
      <h3>On a phone or tablet</h3>
      {isLocalReader() && <p className="muted small">This Paperdesk runs on this computer. A phone cannot open this computer’s localhost address.</p>}
      {here === "android" ? [android, iphone] : [iphone, android]}
    </div>
  );
  return (
    <Section id="capture" title="Capture from my browser" lead="Save the page you’re looking at, just as you see it. This also works for sites that turn Paperdesk away and for pages you’re signed in to.">
      {here === "computer" ? [computer, phone] : [phone, computer]}
      <p className="muted small">What you capture goes into the library of that same browser. <Sync /> brings it to your other devices.</p>
    </Section>
  );
}
