/* Where Google sends the person back after choosing files. The one-time code leaves the address at once; the server
   turns it into a short-lived token, and the chosen files are read straight from Google Drive by this page. */
import { keep, mb, toApp } from "/pick/incoming.js";

const say = (text) => { document.getElementById("say").textContent = text; };
const asked = new URLSearchParams(location.search);
history.replaceState(null, "", location.pathname);

const API = "https://www.googleapis.com/drive/v3/files/";
const RANGE = 4 * 1024 * 1024, LARGEST = 300 * 1024 * 1024, MOST = 20;
const GOOGLE = "application/vnd.google-apps.";
const stop = (message) => { throw new Error(message); };

function started() {
  let kept = null;
  try { kept = JSON.parse(sessionStorage.getItem("paperdesk-drive")); sessionStorage.removeItem("paperdesk-drive"); } catch { /* none */ }
  if (asked.get("error") === "access_denied") stop("Nothing was chosen.");
  if (asked.get("error") === "admin_policy_enforced") stop("Your organisation doesn’t allow this. Ask its administrator, or download the file and upload it.");
  if (asked.get("error")) stop("Google didn’t allow this. Download the file, then upload it.");
  if (!asked.get("code")) stop("Start from Paperdesk: Add, then Upload a file.");
  if (!kept || kept.state !== asked.get("state")) stop("This answer doesn’t belong to what you started here, so it wasn’t used. Choose from Google Drive again.");
  const ids = (asked.get("picked_file_ids") || "").split(",").filter(Boolean);
  if (!ids.length) stop("Nothing was chosen.");
  return { ids: ids.slice(0, MOST), verifier: kept.verifier, over: ids.length > MOST };
}

async function token(verifier) {
  const answer = await fetch("/api/import/drive-token", {
    method: "POST", credentials: "same-origin", cache: "no-store", headers: { "content-type": "application/json", "x-paperdesk": "1" },
    body: JSON.stringify({ code: asked.get("code"), verifier, redirectUri: location.origin + location.pathname }),
  });
  const body = await answer.json().catch(() => null);
  if (answer.status === 401) stop("Sign in to Paperdesk first, then choose from Google Drive again.");
  if (!answer.ok || !body || !body.token) stop((body && body.error) || "Paperdesk’s server didn’t answer. Try again.");
  return body.token;
}

async function drive(url, key, headers) {
  const answer = await fetch(url, { headers: Object.assign({ Authorization: "Bearer " + key }, headers), credentials: "omit", referrerPolicy: "no-referrer" });
  if (answer.status === 403) stop("Google Drive wouldn’t hand out that file. If it is a shortcut, choose the original; a work file may have downloads switched off.");
  if (!answer.ok) stop("Google Drive didn’t hand out the file (error " + answer.status + "). Try again.");
  return answer;
}

/** Google documents come out as Markdown, or as EPUB when they are too long or odd for that. */
async function exported(id, key, name) {
  try {
    const blob = await (await drive(API + id + "/export?mimeType=" + encodeURIComponent("text/markdown"), key)).blob();
    return new File([blob], name + ".md", { type: "text/markdown" });
  } catch {
    const blob = await (await drive(API + id + "/export?mimeType=" + encodeURIComponent("application/epub+zip"), key)).blob();
    return new File([blob], name + ".epub", { type: "application/epub+zip" });
  }
}

async function one(id, key, i, n) {
  if (!/^[\w-]+$/.test(id)) stop("Google sent something Paperdesk can’t read.");
  const about = await (await drive(API + id + "?fields=name,mimeType,size,capabilities/canDownload&supportsAllDrives=true", key)).json();
  const label = (n > 1 ? i + 1 + " of " + n + ": " : "") + about.name;
  if (about.capabilities && about.capabilities.canDownload === false) stop("The owner of “" + about.name + "” doesn’t allow downloads.");
  if (about.mimeType === GOOGLE + "shortcut") stop("“" + about.name + "” is only a shortcut. Choose the original file.");
  say("Downloading " + label);
  if (about.mimeType === GOOGLE + "document") return exported(id, key, about.name);
  if (about.mimeType.startsWith(GOOGLE)) stop("“" + about.name + "” can’t be read here. Download it as a PDF, then upload that.");
  const size = Number(about.size) || 0, parts = [];
  if (size > LARGEST) stop("“" + about.name + "” is over 300 MB.");
  for (let from = 0; from < size; from += RANGE) {
    const answer = await drive(API + id + "?alt=media&supportsAllDrives=true", key, { Range: "bytes=" + from + "-" + (Math.min(size, from + RANGE) - 1) });
    parts.push(await answer.blob());
    say("Downloading " + label + " (" + mb(Math.min(size, from + RANGE)) + " of " + mb(size) + ")");
  }
  const file = new File(parts, about.name, { type: about.mimeType });
  if (file.size !== size) stop("The download of “" + about.name + "” was cut off. Choose it again.");
  return file;
}

async function run() {
  const { ids, verifier, over } = started();
  const key = await token(verifier), files = [], troubles = [];
  for (const [i, id] of ids.entries()) {
    try { files.push(await one(id, key, i, ids.length)); } catch (e) { troubles.push(e.message); }
  }
  if (over) troubles.push("Only the first " + MOST + " files are taken at once.");
  if (files.length) await keep(files);
  if (!troubles.length) return toApp();
  say(troubles.join(" ") + (files.length ? " The others are ready: go back to Paperdesk." : ""));
  if (files.length) document.querySelector("a.back").href = "/#/add?incoming=1";
}

run().catch((e) => say(e.message));
