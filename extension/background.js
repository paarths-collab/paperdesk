// Takes a page from the tab the person is looking at and hands it to their own Paperdesk, and to nobody else.
// How that stays safe is explained in README.md; the rule itself is mayHave() in shared.js.
import { captureAddress, isKey, KEEP_FOR, mayHave, newKey, sitePattern } from "./shared.js";
import { readPage } from "./read-page.js";

const api = globalThis.browser ?? globalThis.chrome;

/** From this many characters a page leaves its scripts and styles behind; above the second it can't be sent. */
const LIGHT = 2_000_000, MOST = 15_000_000;
/** If Paperdesk hasn't asked for the page by now, it needs the person: to sign in, or because it isn't running. */
const PATIENCE = 8_000;

const setUp = async () => (await api.storage.local.get("origin")).origin ?? "";

// ── Connecting: once, to one address ─────────────────────────────────

/** Is there really a Paperdesk at this address? At exactly this one: where it only leads on to another, no page would arrive. */
async function checkThere(origin) {
  const answer = await fetch(`${origin}/manifest.webmanifest`, { credentials: "omit", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000) }).catch(() => null);
  const manifest = await answer?.json().catch(() => null);
  if (manifest?.name === "Paperdesk") return "";
  return `${answer ? "What answers at that address isn’t Paperdesk." : "Nothing answered at that address."} Check it, or open your Paperdesk in a tab and press this button there.`;
}

/** Puts bridge.js on the connected Paperdesk: whenever it opens, and in tabs where it is open already. */
async function putBridge(origin) {
  const script = { id: "bridge", matches: [sitePattern(origin)], js: ["bridge.js"], runAt: "document_start" };
  const [there] = await api.scripting.getRegisteredContentScripts({ ids: [script.id] });
  if (there?.matches[0] === script.matches[0]) return;
  await (there ? api.scripting.updateContentScripts([script]) : api.scripting.registerContentScripts([script]));
  for (const tab of await api.tabs.query({ url: script.matches })) {
    await api.scripting.executeScript({ target: { tabId: tab.id }, files: script.js }).catch(() => {}); // a tab that is just closing
  }
}

const connecting = new Map();
/** Connects once, however many ask for the same address meanwhile: the popup, and the browser when it is allowed. All get the one answer. */
function connect(wanted) {
  const { origin } = wanted;
  if (!connecting.has(origin)) connecting.set(origin, connectTo(wanted).finally(() => connecting.delete(origin)));
  return connecting.get(origin);
}

/** Remembers the address, once the browser allows it. `seen`: the person is looking at this Paperdesk, so there is nothing to check. */
async function connectTo({ origin, seen }) {
  const site = sitePattern(origin), before = await setUp();
  if (!(await api.permissions.contains({ origins: [site] }))) return { origin, problem: "Without that permission a page can’t be handed to your Paperdesk." };
  const problem = seen || origin === before ? "" : await checkThere(origin);
  await api.storage.session.remove("wanted");
  if (!problem) {
    await api.storage.local.set({ origin });
    await putBridge(origin);
  }
  await allowOnly(problem ? before : origin);
  return { origin, problem };
}

/** The one address stays allowed: no other that turned out wrong, and not the one before. */
async function allowOnly(origin) {
  const { origins = [] } = await api.permissions.getAll();
  const others = origins.filter((site) => !origin || site !== sitePattern(origin));
  if (others.length) await api.permissions.remove({ origins: others }).catch(() => {});
}

// The browser's question usually closes the popup that asked it: go on from here, and open it again to say how it went.
// A popup that is open, still or again, asks for itself.
api.permissions.onAdded.addListener(async () => {
  const { wanted } = await api.storage.session.get("wanted");
  if (!wanted || (await popupIsOpen())) return;
  const went = await connect(wanted);
  if (await popupIsOpen()) return;
  await api.storage.session.set({ went, link: wanted.link });
  try { await api.action.openPopup(); } catch { await badge(went.problem ? "!" : "✓", 6_000); }
});

// ── Orders: a page on its way ────────────────────────────────────────
// An order waits in the browser's memory (storage.session: never on disk, and no page or bridge can read it).

const nameOf = (key) => `order:${key}`;
const orderFor = async (key) => (isKey(key) ? (await api.storage.session.get(nameOf(key)))[nameOf(key)] : undefined);
const putOrder = (order) => api.storage.session.set({ [nameOf(order.key)]: order });
/** A whole book on one page can be more than that store takes (10 MB). It stays with this script, which lives long enough unless the person has to sign in first. */
const heavy = new Map();

async function forgetOld() {
  const all = Object.entries(await api.storage.session.get(null));
  await api.storage.session.remove(all.filter(([name, order]) => name.startsWith("order:") && order.until <= Date.now()).map(([name]) => name));
}

/** Keys whose tab is only just opening: too early for an answer. */
const opening = new Set();

/** Opens Paperdesk to fetch something: behind the page the person is on when it is for later, in front when they want to go on there. */
async function send(content, then, from) {
  const origin = await setUp();
  await putBridge(origin);
  await forgetOld();
  const key = newKey();
  opening.add(key);
  try {
    const url = captureAddress(origin, key, then), active = then !== "later";
    // In front it belongs to the page it came from: closing it leads back there. Behind, it stays out of the way at the end.
    const place = active ? { index: from.index + 1, openerTabId: from.id } : {};
    const tab = await api.tabs.create({ url, active, windowId: from.windowId, ...place })
      .catch(() => api.tabs.create({ url, active })); // from a window that takes no more tabs
    const order = { key, then, tab: tab.id, until: Date.now() + KEEP_FOR };
    await putOrder({ ...order, content }).catch(() => { heavy.set(key, content); return putOrder({ ...order, content: "heavy" }); });
  } finally { opening.delete(key); }
  if (then === "later") setTimeout(() => void nudge(key), PATIENCE);
  return key;
}

const saveLink = async ({ tab, link }) => ({ key: await send({ part: "link", ...link }, "later", await api.tabs.get(tab)) });

async function savePage({ tab: id, part, then }) {
  const tab = await api.tabs.get(id);
  const [answer] = await api.scripting.executeScript({ target: { tabId: id }, func: readPage, args: [part, LIGHT, MOST] }).catch(() => []);
  const page = answer?.result;
  if (!page) return { problem: "The browser didn’t let this page be read. Reload it and try again." };
  if (page.tooBig) return { problem: "This page is too big to hand over in one go. Select the part you want and save only that." };
  return { key: await send(page, then, tab) };
}

/** Gives the page away: once, and only to the Paperdesk tab that was opened for it. */
async function handOver(key, sender) {
  if (opening.has(key)) return {};
  const order = await orderFor(key);
  if (!order?.content || !mayHave(order, sender, { id: api.runtime.id, origin: await setUp() })) return { gone: true };
  const { content, ...rest } = order;
  await putOrder(rest);
  if (content !== "heavy") return { page: content };
  const page = heavy.get(key);
  heavy.delete(key);
  return page ? { page } : { gone: true };
}

const text = (value, most = 400) => (typeof value === "string" ? value.slice(0, most) : "");
/** Paperdesk says how it went. With `more`, its tab is still sending the item to the person's other devices, and says when that is done. */
async function hear(key, news, sender) {
  const order = await orderFor(key);
  if (!mayHave(order, sender, { id: api.runtime.id, origin: await setUp() })) return;
  if (!news?.more) await api.storage.session.remove(nameOf(key));
  if (order.then !== "later") return; // the person is there and sees it
  if (news?.state !== "sent") {
    const state = ["saved", "known"].includes(news?.state) ? news.state : "failed";
    const shown = await tellPopup({ key, state, id: text(news?.id, 80), title: text(news?.title), note: text(news?.note) });
    if (!shown && state === "failed") { await show(order.tab); return; }
    if (!shown) await badge("✓", 6_000);
  }
  if (news?.more) return;
  const tab = await api.tabs.get(order.tab).catch(() => null);
  if (tab && !tab.active) await api.tabs.remove(tab.id);
}

/** The popup, if it is waiting for this news, answers true. */
const tellPopup = (news) => api.runtime.sendMessage({ to: "popup", ...news }).catch(() => false);
const popupIsOpen = () => tellPopup({ hello: true });

async function show(id) {
  await badge("");
  const tab = await api.tabs.update(id, { active: true }).catch(() => null);
  if (tab) await api.windows.update(tab.windowId, { focused: true });
  return { gone: !tab };
}

async function nudge(key) {
  const order = await orderFor(key);
  if (order?.content && !(await tellPopup({ key, state: "waiting" }))) await show(order.tab);
}

let wipe;
async function badge(sign, forMs = 0) {
  clearTimeout(wipe);
  await api.action.setBadgeBackgroundColor({ color: "#1b7443" });
  await api.action.setBadgeText({ text: sign });
  if (forMs) wipe = setTimeout(() => void badge(""), forMs);
}

// ── What sets it off ─────────────────────────────────────────────────

api.runtime.onMessage.addListener((message, sender, answer) => {
  if (sender.id !== api.runtime.id || message?.to) return;
  // Only our own popup gives orders; a page's bridge can do no more than ask for its page and report on it.
  const own = sender.url?.startsWith(api.runtime.getURL(""));
  const work = message?.type === "take" ? handOver(message.key, sender)
    : message?.type === "result" ? hear(message.key, message.news, sender)
    : !own ? undefined
    : message?.type === "connect" ? connect(message)
    : message?.type === "save" ? (message.link ? saveLink(message) : savePage(message))
    : message?.type === "show" ? orderFor(message.key).then((order) => (order ? show(order.tab) : { gone: true }))
    : undefined;
  if (!work) return;
  work.then(answer, () => answer({ problem: "Something went wrong in the browser. Try again." }));
  return true; // the answer comes later
});

// "Save link to Paperdesk": the popup opens, saves the link and shows how it goes. It has to be asked for at once,
// because some browsers open it only during the click.
api.contextMenus.onClicked.addListener(async (info, tab) => {
  const link = { url: info.linkUrl, title: text(info.linkText, 120) };
  const noted = api.storage.session.set({ link });
  try { await api.action.openPopup(); } catch {
    await noted;
    if (!(await setUp())) return void api.tabs.create({ url: api.runtime.getURL(`popup.html?tab=${tab.id}`) });
    await api.storage.session.remove("link");
    await badge("…", 60_000);
    await saveLink({ tab: tab.id, link });
  }
});

api.runtime.onInstalled.addListener(async () => {
  await api.contextMenus.removeAll();
  api.contextMenus.create({ id: "save-link", title: "Save link to Paperdesk", contexts: ["link"], targetUrlPatterns: ["http://*/*", "https://*/*"] });
  // An update takes our script off the connected address.
  const origin = await setUp();
  if (origin && (await api.permissions.contains({ origins: [sitePattern(origin)] }))) await putBridge(origin);
});
