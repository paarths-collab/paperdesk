// The small window under the toolbar button: what is on this page, the ways to save it, and what came of it.
import { checkAddress, itemAddress, kindOf, sitePattern } from "./shared.js";
import { lookAtPage } from "./read-page.js";

const api = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);

/** Shows one view, and puts the keyboard on its main button. */
function view(id) {
  for (const section of document.querySelectorAll("main > section")) section.hidden = section.id !== id;
  $(id).querySelector("[data-first]")?.focus();
}
function busy(says, title = "") {
  $("busy-says").textContent = says;
  $("busy-title").textContent = title;
  view("busy");
}
/** How it ended: a line, some words, and one button. */
function outcome({ says, text = "", note = "", button = "", run, good = false }) {
  $("tick").toggleAttribute("hidden", !good);
  $("outcome-says").textContent = says;
  $("outcome-text").textContent = text;
  $("outcome-note").textContent = note;
  $("outcome-button").textContent = button;
  $("outcome-button").hidden = !button;
  $("outcome-button").onclick = run ?? null;
  view("outcome");
  if (!button) $("outcome-head").focus(); // so that it is read aloud
}
/** Opens an address of the person's Paperdesk in a new tab. */
async function go(address) {
  await api.tabs.create({ url: address });
  window.close();
}

let tab, seen, origin = "";
/** A link to save, when this window was opened by "Save link to Paperdesk". */
let link;
/** The hand-over this window is waiting for, and what to offer if it fails. */
let waitingFor = "", slow, orElse;

const siteOf = (address) => { try { return new URL(address).host.replace(/^www\./, ""); } catch { return ""; } };
/** "notes.txt": a plain text file has no title. */
const fileOf = (address) => { try { return decodeURIComponent(new URL(address).pathname.split("/").pop()); } catch { return ""; } };
const quoted = (title) => (title ? `“${title}”` : "");

// ── Where Paperdesk is ───────────────────────────────────────────────

/** The Paperdesk the person is looking at, if it is one they haven't connected. */
const another = () => { const here = seen?.paperdesk ? checkAddress(seen.address).origin : ""; return here === origin ? "" : here; };

/**
 * Asks for the address: "is it this one?" when a Paperdesk is in front, otherwise (or once something was typed) a field.
 * Any website can look like a Paperdesk. So when one is connected already, keeping it is the main button.
 */
function askAddress({ problem = "", typed } = {}) {
  const front = another(), here = typed === undefined || typed === front ? front : "";
  const shown = !here ? "address-form" : origin ? "other-one" : "this-one";
  for (const id of ["address-form", "other-one", "this-one"]) $(id).hidden = id !== shown;
  $("this-address").textContent = here;
  $("two-of-them").textContent = `You save to ${siteOf(origin)}. This one is at ${siteOf(here)}.`;
  $("keep").textContent = `Keep ${siteOf(origin)}`;
  $("switch").textContent = `Save to ${siteOf(here)} from now on`;
  $("use-this").onclick = $("switch").onclick = () => connect(here, true);
  $("address").value = typed ?? origin;
  for (const line of document.querySelectorAll("#connect .problem")) line.textContent = problem;
  $("back").hidden = !origin || !!here;
  view("connect");
  $({ "address-form": "address", "other-one": "keep", "this-one": "use-this" }[shown]).focus();
}
$("another").onclick = () => askAddress({ typed: "" });
$("keep").onclick = () => window.close();

const allowed = (address) => api.permissions.contains({ origins: [sitePattern(address)] });
const REFUSED = "Without that permission a page can’t be handed to your Paperdesk.";

/** `here`: the person is looking at this Paperdesk. The browser only asks while the click is being handled, so nothing may come before it. */
async function connect(address, here = false) {
  const asked = api.permissions.request({ origins: [sitePattern(address)] });
  // This window usually closes while the browser asks; the background then goes on from this and opens it again.
  const wanted = { origin: address, seen: here, link };
  void api.storage.session.set({ wanted });
  if (await asked.catch(() => false)) await finish(wanted);
  else askAddress({ problem: REFUSED, typed: address });
}
async function finish({ origin, seen }) {
  busy("Connecting…", origin);
  connected(await api.runtime.sendMessage({ type: "connect", origin, seen }));
}
/** How connecting went: { origin }, and a problem if there was one. */
function connected(went) {
  if (went.problem) return askAddress({ problem: went.problem, typed: went.origin });
  origin = went.origin;
  if (link) saveLink();
  else thisPage({ says: "Connected", good: true, text: "Now open something you want to read and press this button there." });
}

$("address-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const { origin: address, problem } = checkAddress($("address").value);
  if (problem) { $("address-problem").textContent = problem; $("address").focus(); }
  else void connect(address);
});
$("change").onclick = () => askAddress();
$("back").onclick = () => (link ? saveLink() : thisPage());

// ── This page ────────────────────────────────────────────────────────

/** The ways to save it, or why it can't be (`instead`: something better to say then). */
function thisPage(instead) {
  const kind = kindOf(seen?.address ?? tab.url, seen, origin);
  if (kind === "page") ready();
  else outcome(instead ?? CANT[kind]);
}

function ready() {
  $("page-title").textContent = seen.title.trim() || fileOf(seen.address) || "This page";
  $("page-site").textContent = siteOf(seen.address);
  $("selection").hidden = !seen.selection;
  $("selected-words").textContent = quoted(seen.selection);
  $("saves-to").textContent = `Saves to ${siteOf(origin)}`;
  view("ready");
}

async function save(what, title) {
  busy("Saving…", title);
  const answer = await api.runtime.sendMessage({ type: "save", tab: tab.id, ...what });
  if (!answer?.key) return failed(answer?.problem);
  // Paperdesk is in front now, and the rest happens there.
  if (what.then !== "later") return window.close();
  waitingFor = answer.key;
  slow = setTimeout(() => needsYou("It is taking longer than usual."), 45_000);
}
function savePage(then, part = "page") {
  orElse = { button: "Try again", run: ready };
  void save({ then, part }, seen.title);
}
function saveLink() {
  orElse = { button: "Open the page", run: () => go(link.url) };
  void save({ then: "later", link }, link.title || siteOf(link.url));
}
for (const button of document.querySelectorAll("[data-then]")) button.onclick = () => savePage(button.dataset.then, button.dataset.part);

const failed = (note) => outcome({ says: "That didn’t work", text: note || "Something went wrong. Try again.", ...orElse });
const needsYou = (text) => outcome({ says: "Paperdesk needs you", text, button: "Go to Paperdesk", run: async () => {
  const { gone } = await api.runtime.sendMessage({ type: "show", key: waitingFor });
  if (gone) failed("The Paperdesk tab was closed before this page was saved.");
  else window.close();
} });

/** What the background hears from Paperdesk. The answer `true` tells it that somebody is looking. */
api.runtime.onMessage.addListener((news, sender, answer) => {
  if (sender.id !== api.runtime.id || news?.to !== "popup") return;
  if (news.hello) return answer(true); // it only wanted to know whether this window is open
  if (!waitingFor || news.key !== waitingFor) return;
  answer(true);
  clearTimeout(slow);
  const open = { button: "Open", run: () => go(itemAddress(origin, news.id)) };
  if (news.state === "saved") outcome({ says: "Saved", good: true, text: quoted(news.title), note: news.note, ...open });
  else if (news.state === "known") outcome({ says: "Already in your library", good: true, text: quoted(news.title), ...open });
  else if (news.state === "waiting") needsYou("It may want you to sign in. This page is saved as soon as Paperdesk is open.");
  else failed(news.note);
});

const upload = { button: "Upload in Paperdesk", run: () => go(`${origin}/#/add?tab=pdf`) };
const CANT = {
  paperdesk: { says: "This is your Paperdesk", text: "Open something you want to read in another tab and press this button there." },
  closed: { says: "This page can’t be saved", text: "Browsers keep their own pages closed, and this isn’t an article. Open something you want to read and press this button there." },
  reader: { says: "This is your browser’s reader view", text: "Browsers keep it closed. Leave it with the button in the address bar, then press this button again." },
  locked: { says: "This page can’t be saved", text: "Your browser doesn’t let it be read. If it is a PDF, download it first, then upload it in Paperdesk.", ...upload },
  pdf: { says: "This is a PDF", text: "Download it first, then upload it in Paperdesk.", ...upload },
  file: { says: "This is a file on your computer", text: "Upload it in Paperdesk, or copy its words and paste them there.", button: "Open Paperdesk", run: () => go(`${origin}/#/add`) },
};

/** What the page says about itself, or null where the browser lets nobody look. (Chrome refuses there, Firefox answers with nothing.) */
async function look() {
  try { return (await api.scripting.executeScript({ target: { tabId: tab.id }, func: lookAtPage }))[0].result ?? null; } catch { return null; }
}

async function start() {
  // Opened as a tab of its own (?tab=), it is about the tab it came from.
  const asked = Number(new URLSearchParams(location.search).get("tab"));
  tab = asked ? await api.tabs.get(asked) : (await api.tabs.query({ active: true, currentWindow: true }))[0];
  seen = await look();
  origin = (await api.storage.local.get("origin")).origin ?? "";
  const left = ["went", "link", "wanted"], { went, wanted, ...given } = await api.storage.session.get(left);
  await api.storage.session.remove(left);
  link = given.link;
  if (went) return connected(went);
  if (wanted && (await allowed(wanted.origin))) { // opened by hand while the background is still at it
    link ??= wanted.link;
    return finish(wanted);
  }
  if (!origin || (another() && !link) || !(await allowed(origin))) return askAddress(wanted && { problem: REFUSED, typed: wanted.origin });
  if (link) saveLink();
  else thisPage();
}
void start();
