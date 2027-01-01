// Runs on the person's own Paperdesk (background.js puts it there) and carries notes between that page and the
// extension. It decides nothing: the background gives a page only to the tab it opened, for its one-time key.
(() => {
  if (globalThis.paperdeskBridge) return; // already here: the page was open when Paperdesk was connected
  globalThis.paperdeskBridge = true;
  const api = globalThis.browser ?? globalThis.chrome;
  const say = (note) => window.postMessage(note, location.origin);
  const ask = (note) => api.runtime.sendMessage(note).catch(() => null);
  /** The browser puts this script on every port of a host; it speaks only on the connected one. */
  const atHome = async () => (await api.storage.local.get("origin")).origin === location.origin;
  const hello = async () => { if (await atHome()) say({ type: "paperdesk-extension", version: api.runtime.getManifest().version }); };

  window.addEventListener("message", async ({ source, origin, data }) => {
    // Only Paperdesk's own window. (Without an id this script was left behind by a removed extension.)
    if (source !== window || origin !== location.origin || !api.runtime?.id || !/^paperdesk-/.test(data?.type)) return;
    if (!(await atHome())) return;
    if (data.type === "paperdesk-extension?") void hello();
    else if (data.type === "paperdesk-ready") {
      const answer = await ask({ type: "take", key: data.key });
      if (answer?.page) say({ type: "paperdesk-page", key: data.key, page: answer.page });
      else if (answer?.gone) say({ type: "paperdesk-gone", key: data.key });
    } else if (data.type === "paperdesk-result") void ask({ type: "result", key: data.key, news: data.news });
  });
  api.storage.onChanged.addListener((changes) => { if (changes.origin) void hello(); });
  void hello();
})();
