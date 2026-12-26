# Save to Paperdesk

The browser extension of Paperdesk, for Chrome, Edge, Brave and Firefox. One press saves the page you are looking at, the words you selected or a link to your own Paperdesk. It also works on sites that forbid the bookmark button.

It is plain JavaScript without packages, a build step, tracking or code from elsewhere. The same files run in all four browsers.

## Using it

Press the Paperdesk button in the toolbar, or **Alt+Shift+K** (on a Mac, Option+Shift+K).

- **Save to Paperdesk** keeps the page for later. You stay where you are.
- **Save and…** opens it in Paperdesk to read now, to listen to, or one sentence at a time.
- **Save only the selection** appears when words are selected. They become an item of their own.
- **Look at it first** shows the page in Paperdesk before anything is saved.
- Right-click a link and choose **Save link to Paperdesk** to save it without opening it.

It can't save a browser's own pages, a browser's reader view, or a PDF opened in the browser. It says so, and what to do instead.

The shortcut can be changed: in Chrome, Edge and Brave at `chrome://extensions/shortcuts`; in Firefox at `about:addons`, under the gear, **Manage Extension Shortcuts**. (Alt+Shift+P and Alt+Shift+S were no choice: Chrome keeps the first for itself and Firefox the second.)

## Installing it

Until it is in the stores, the steps are in the app under **Settings → Capture → Browser extension**, with a button that downloads it. To work on it, load this folder directly: **Load unpacked** at `chrome://extensions`, or **Load Temporary Add-on…** at `about:debugging#/runtime/this-firefox` (choose `manifest.json`).

The first press asks for the address of your Paperdesk. The easiest way is to press the button while your Paperdesk is open. The address must start with `https://`; plain `http` is accepted for this computer only (`localhost`, `127.0.0.1`).

## How a page is handed over

The page goes from the tab you are in to a new tab of your Paperdesk, inside your browser. Another website must not be able to read such a page, or slip one of its own into your library. So:

1. When you press Save, the extension reads the tab in front, makes up a key of 192 random bits, and opens `#/capture?from=extension&key=…` on your Paperdesk. The page itself is not in the address. It waits in the browser's memory (`storage.session`), which no website and no page script can read, and never on disk.
2. A small script of the extension (`bridge.js`) runs on your Paperdesk's address and nowhere else. Paperdesk asks it for the page with the key from its address, using messages inside its own window. The script passes the question on and decides nothing itself.
3. The extension answers only if everything fits: its own script asks, from the page itself and not from a frame inside it, on exactly the connected address (scheme, host and port), in the very tab that was opened for this page, with its key, within ten minutes, and for the first time. The rule is `mayHave` in `shared.js`.
4. Paperdesk accepts a page only from its own window and only for the key in its own address (`acceptHandOver` in `src/ui/capture-logic.ts`). It then removes the key from the address.

A website that opens `#/capture?from=extension&key=…` by itself gets nothing in: its messages come from another window, and the extension has nothing under a key it didn't make. A website that only looks like a Paperdesk gets nothing out either: once yours is connected, the window names both addresses, and its main button keeps yours. Saving without a preview (`then=read`, `listen`, `sentence` or `later`) works only for pages that came this way, because you already pressed Save. The bookmark button and the iPhone shortcut keep their own rules and always show the page first.

Once Paperdesk has saved something "for later", its tab closes by itself. With Sync on it waits up to 20 seconds until the new item has left for your other devices.

## What it may do, and why

| Permission | Why |
| --- | --- |
| `activeTab` | To read the page in front, only when you press the button, the shortcut or the menu entry. It can't see other tabs. |
| `scripting` | To take a copy of that page as you see it, and to put `bridge.js` on your Paperdesk. |
| `contextMenus` | For "Save link to Paperdesk". |
| `storage` | To remember the address of your Paperdesk, and to hold a page for the moment until Paperdesk fetches it. |
| Access to one site (asked for once) | Your Paperdesk's address, so that `bridge.js` can run there. The manifest has to list `https://*/*` as *optional*, because nobody can know the address beforehand. The browser asks you about that one site only. If you connect another address later, the extension gives the permission for the old one back, and the same for an address that turns out to be wrong. |

The extension keeps one thing: that address. The only request it makes itself is one for `/manifest.webmanifest` at an address you typed, to see whether a Paperdesk answers there. Everything else happens between two tabs of your browser. It doesn't look at your password, your library or your history.

It is switched off in private windows. A page saved there would go into a private library that vanishes with the window.

## The files

| File | What it does |
| --- | --- |
| `manifest.json` | What the browser needs to know. |
| `popup.html`, `popup.css`, `popup.js` | The small window under the button. |
| `background.js` | Connects to one address, hands pages over, and listens for how it went. |
| `bridge.js` | Runs on your Paperdesk only, and passes messages on. |
| `read-page.js` | The two functions that read the page in front. They change nothing in it. |
| `shared.js` | The rules without a browser: addresses, keys, who may have a page. |
| `icons/` | `public/icons/margin-note.svg`, drawn at 16, 32, 48 and 128 pixels. |

The tests are `src/ui/extension*.test.ts(x)`, `src/ui/capture-ways.test.tsx` and `scripts/pack-extension.test.mjs`. `npm run build:frontend` packs the folder into `dist/extension/paperdesk-extension.zip`. The same files always give the same zip. This README stays out of it.

When something changes here, raise `version` in `manifest.json`. **Settings → Capture** then tells people who have an older one, because without a store nothing updates it for them.

## Publishing it

This needs accounts in the owner's name, so it is a separate step. The code and the zip are ready for it.

**Accounts**

- Chrome Web Store (also serves Brave): a Google account registered as a Chrome Web Store developer. There is a small one-time fee.
- Microsoft Edge Add-ons: a Microsoft Partner Center account.
- Firefox Add-ons (addons.mozilla.org): a Mozilla account.

Upload `dist/extension/paperdesk-extension.zip` to each. Firefox recognises the extension by the id in `manifest.json`, so keep it. Reviewers need a Paperdesk to try it on: give them a test address with a password, or the steps under "Run locally" in the main README.

**Listing texts**

- Name: Save to Paperdesk
- Short text: Saves the article you are reading to your own Paperdesk, to read, listen to or go through one sentence at a time.
- Long text:

  > Save what you want to read, and read it your way.
  >
  > Press the button on any article and it is in your Paperdesk: without the clutter around it, in the type and colours that suit you. Keep it for later, read it now, listen to it, or go through it one sentence at a time.
  >
  > You can save only the words you selected, or a link without opening it.
  >
  > You need your own Paperdesk. The extension asks for its address once and hands pages to that address only. It reads a page only when you press its button. It has no account, no tracking and no advertising.

- Category: accessibility, or the nearest the store has. Language: English.
- Support address and website: the owner's.

**Pictures** (1280 × 800, with an article you may show, best one of your own)

1. The window over an article, with its ways to save.
2. Some words selected, and "Save only the selection".
3. "Saved", with the article still behind it.
4. The same article in Paperdesk.
5. The window at night, in dark colours.

The Chrome Web Store also asks for a small tile (440 × 280). The 128-pixel icon is in the zip.

**Privacy answers**

- Single purpose: saving the page in front to the person's own Paperdesk.
- Why each permission: the table above.
- Code from elsewhere: none.
- What it handles: the content and address of a page the person chooses to save. It goes to the Paperdesk they entered, inside their browser. The publisher receives nothing. It is not sold, not shared, and not used for anything else.
- In Chrome's form, tick "Website content", because the extension handles it, and explain it with the sentence above. For Firefox the manifest says `none`, because nothing leaves the browser through the extension. If a reviewer sees that differently, the value is `websiteContent`.
- The stores ask for the address of a privacy policy. This is enough for one:

  > Save to Paperdesk reads a page only when you press its button, its shortcut or its menu entry. It hands that page to the Paperdesk whose address you entered, and to nobody else. In your browser it keeps that address, and the page itself until Paperdesk has fetched it. We receive no data, and there is no tracking.

Once it is published, put the store links into `src/ui/settings/ExtensionHelp.tsx` in place of the steps for installing it by hand.
