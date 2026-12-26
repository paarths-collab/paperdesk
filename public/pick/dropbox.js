/* "Choose from Dropbox". The files chosen there are fetched from Dropbox by this page and handed to the app.
   Dropbox's own script runs on this page, and the page is at the app's address: the browser therefore doesn't keep
   that script away from the library saved there. The app's own pages never load it, and the button is only there
   once the server's owner has set a Dropbox key (DEPLOYMENT.md says this too). */
import { keep, mb, toApp } from "/pick/incoming.js";

const say = (text) => { document.getElementById("say").textContent = text; };
const button = document.getElementById("choose");
const LARGEST = 300 * 1024 * 1024;

async function appKey() {
  const answer = await fetch("/api/import/config", { headers: { "x-paperdesk": "1" }, credentials: "same-origin", cache: "no-store" });
  if (!answer.ok) throw new Error(answer.status === 401 ? "Sign in to Paperdesk first, then try again." : "Paperdesk’s server didn’t answer. Try again.");
  const key = (await answer.json()).dropbox;
  if (!key) throw new Error("Dropbox isn’t set up on this Paperdesk.");
  return key;
}

function load(key) {
  return new Promise((yes, no) => {
    const script = document.createElement("script");
    script.id = "dropboxjs";
    script.dataset.appKey = key;
    script.src = "https://www.dropbox.com/static/api/2/dropins.js";
    script.onload = yes;
    script.onerror = () => no(new Error("Dropbox couldn’t be reached. Check your connection, or whether something on this device blocks it."));
    document.head.append(script);
  });
}

async function fetchOne(chosen, i, n) {
  const at = new URL(chosen.link);
  if (at.protocol !== "https:" || at.hostname !== "dl.dropboxusercontent.com") throw new Error("Dropbox gave an address Paperdesk doesn’t trust. Download the file and upload it instead.");
  const answer = await fetch(at, { referrerPolicy: "no-referrer", credentials: "omit" });
  if (!answer.ok || !answer.body) throw new Error("“" + chosen.name + "” couldn’t be downloaded. Choose it again.");
  const reader = answer.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    size += value.length;
    if (size > LARGEST) throw new Error("“" + chosen.name + "” is over 300 MB.");
    say("Downloading " + (n > 1 ? i + 1 + " of " + n + ": " : "") + chosen.name + " (" + mb(size) + ")");
  }
  return new File(parts, chosen.name);
}

async function take(list) {
  button.hidden = true;
  try {
    const files = [];
    for (const [i, chosen] of list.entries()) files.push(await fetchOne(chosen, i, list.length));
    await keep(files);
    toApp();
  } catch (e) {
    say(e.message);
    button.hidden = false;
  }
}

button.addEventListener("click", () => {
  window.Dropbox.choose({ linkType: "direct", multiselect: true, success: take, cancel: () => say("Nothing was chosen.") });
});

appKey().then(load).then(() => {
  if (!window.Dropbox || !window.Dropbox.isBrowserSupported()) throw new Error("This browser can’t show Dropbox’s chooser. Download the file, then upload it.");
  say("Your files stay in Dropbox. Only the ones you choose are copied here.");
  button.hidden = false;
}).catch((e) => say(e.message));
