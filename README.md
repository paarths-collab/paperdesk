# Paperdesk

**Read anything. Read your way. Remember what matters.**

Paperdesk is a reader for articles, books and documents, made for people who find reading hard: who lose focus, get tired, don’t take it in, or forget. Everything is kept on your own device. Localhost works without sign-in; the hosted app requires your Paperdesk password. OpenAI is optional: all of reading, listening and remembering works without it.

- **Bring in anything:** articles by link or from the browser, EPUB, PDF, Word, Markdown and text files.
- **Read your way:** dynamic highlighting, spotlight, bold word beginnings, a ruler, finger tracking, one sentence at a time, speed reading, and typefaces, spacing and colours that are easier on the eyes. Each has its own switch, and your own mix can be saved.
- **Listen and read in one place:** the words are marked as they are said, and you go on from exactly where you paused.
- **A help button that is always there:** I lost focus, I’m confused, I’m bored, I’m tired, I forgot, I can’t picture this.
- **Remember it:** colours that make a flashcard, an action or an explanation; a quick check of what stayed with you; questions that come back after 1, 3, 7 and 30 days.
- **Keep going:** short sessions, good places to stop, and your place kept on every device, also without a connection.

[FEATURES.md](FEATURES.md) lists every feature: what is done, what is partly done, what needs an account or a key from you, and what comes later.

## Deploy from GitHub

Connect the same GitHub repository to Railway and Vercel. Keep the root directory at its default on both services. Railway builds the backend with the Dockerfile and Vercel builds the frontend with `vercel.json`. See the [deployment guide](DEPLOYMENT.md) for the required environment variables and the [storage and API overview](CONTRACTS.md) for how the library works.

## One library on Mac and phone

Follow [the deployment guide](./DEPLOYMENT.md) to connect the Vercel app to the Railway backend and Neon Postgres. Sign in with your Railway `READER_ACCESS_KEY` on each trusted device and leave **Keep this device in sync with my library** ticked. It can be changed later under **Settings → Sync**. If your Mac library already lives on localhost, restart the local server after configuring localhost sync, then choose **Settings → Sync → Turn on sync** at the original Mac address. Your existing items will upload automatically. Only Railway needs the Neon connection string. Local use without sync needs no hosted services.

## Run locally

Use Node 22.19 or later (CI uses Node 24). Run these commands from the repository root.

```sh
npm ci
npm run setup:local
npm run build
npm start
```

Open **http://localhost:5173**. For daily use, just run `npm start` from this folder. Keep this terminal running while using voice or importing article links. For code editing use `npm run dev`; `npm run preview` does not include the API.

To enable OpenAI, put your API key in the ignored `.env.local` file:

```dotenv
OPENAI_API_KEY=your-key-here
```

Restart the server after changing settings. The key stays on the server; never put it in notes or browser settings. Notes and reading work without it. OpenAI calls are separately billed.

If port 5173 is occupied, stop your other Paperdesk process or use `READER_PORT=5180 npm start`. **Keep using the same address, port, browser and profile**: `localhost`, `127.0.0.1`, and different ports have separate browser storage. Export a backup before changing them. The server binds only to this computer's loopback address; it is not a phone or public hosting service.

## From reading to practice

On laptops, Studio opens the **Reading guide** beside the text. **Guide** folds it away and remembers your choice on this device. When you need more room, **Focus mode** hides the controls. On smaller screens, use the **Reading guide** button below the title.

1. In **Focus**, write what would make the reading useful. Paperdesk looks for related words in each section on this device. Try the temporary highlights, check the quoted text and keep the passages you want.
2. In **Plan**, edit the proposed steps and choose a start day and pace. Each scheduled action links to its source. Draft steps use instructions from the text or a practice prompt based on its terms.
3. In **Report**, check your understanding, later recall and actions. Mark whether you reached your reading goal. Use **New experiment** to compare a starting measurement with a result after 7 or 30 days. The log and goal check-in stay on this device.
4. On **Home**, open **Reading path** to build a sequence of up to six items from your library. Choose a topic, goal or gap in your recall. Reorder the suggestions and save the path on this device. **Daily plan** (**Plan my day** on a phone) fits the next unfinished item, reviews, actions and measurements into the time you have.
5. Open **Insights** to see how much reading time went into each item, what you remembered and what you tried. Compare the last 7 or 30 days with the previous period, or choose all time. Treat changes in your results as clues about what to try next.

## Hermes reading coach

After [connecting a private Hermes Agent gateway](docs/hermes.md), turn on **Use AI** and **Settings → Reading → Learning → Use Hermes**. Enabling Hermes alone sends no passages.

- **Ask once.** Select a passage, choose **⋯ → Hermes**, review the preview and press **Ask Hermes**. With **My selection**, only the selection menu is available.
- **Personalize.** Turn on **Learn from study history** to adapt your daily plan and guide to recent reviews, study time and outcomes. This stays on the device by default. **Share study patterns** separately lets Hermes use a summary and learned preference on personal requests.
- **Coach while reading.** In **Guide → Coach**, review what will be shared and allow one visit or turn on **Remember for this item** before allowing. Set a request limit. At reading breaks Hermes can offer a quoted insight, a challenge, an exercise and drafts of a flashcard and an action. You choose what to save. Revoke permission in Coach or Learning settings.

## Personal notes

Choose **Notes → New note**, or **Add → Write a personal note**. Type freely; the first line becomes the title and your changes save automatically. The editor supports headings, bold, italics, lists, checklists, tables and links. Pin notes, add tags, search them, import Markdown, or download a note as Markdown. Article notepads and standalone personal notes share the Notes screen.

Notes need no article, account, network, API key or cloud database. Earlier note versions and deleted work are available in Recovery. An empty draft is saved once you type something.

## Reading and voice

- Import an article link, paste captured page content, or upload files: EPUB, PDF, Word (.docx), Markdown, plain text and saved web pages, one or many at once, or drop them anywhere in the window. Books keep their chapters, footnotes and pictures. They are read on your device. Copy-protected books can’t be opened; the Add screen explains what is possible with books from Kindle, Kobo and Google Play.
- Paperdesk says so when something looks like an item you already have. **Settings → Backup and storage → Look for doubles** goes through the whole library.
- Save the page you are looking at with one press: the browser extension for Chrome, Edge, Brave and Firefox ([extension/README.md](./extension/README.md)), a bookmark button, or the Share menu of a phone. **Settings → Capture** has the steps.
- Select words to see **Meaning**, **Highlight**, **Note** and **More**. **Meaning** explains them by AI in their sentence and saves them in **Notes → My Words**; a saved word opens its meaning again without asking anything. **More** holds the colours, **Look up** (the dictionary), Explain, flashcards and actions, translating, Ask AI, the notepad, searching, listening and copying. What each colour means and does is yours to choose in **Settings → Appearance**.
- **Ways to read** (key **W**) holds every reading aid. **?** opens the list of keys, and **Settings → Reading** lets you change them, the touch gestures and the learning plan.
- Listening uses the voices of your device. A voice that sends the text over the internet only speaks if you choose it.
- Each item has its own page (**Details** in the library) with its facts, highlights and notepad. Its **Edit** tab changes the title, author, cover, genre, folder, tags and summary.
- Tap the microphone in a new note, a note editor or an AI question. The glyphs react to your voice. Stopping sends the saved recording for transcription. You can edit a dictated question before sending it. The plus button uploads audio.
- On **Home**, tap the orange sparkle button beside Search or above the phone navigation to open **Paperdesk AI**. Choose a saved article or note to include its text with your question. Follow-ups include recent messages. Minimize and reopen the card to continue chatting. Chats are cleared when you leave Home or reload. Use **Save as note** to keep a reply.
- In **Paperdesk AI**, **Ask AI** or **Ask this note**, focus the question field and open the model menu to use a preset or a specific OpenAI model for that chat. Tap the bars to cycle thinking effort. Named models use the selected preset’s request allowance. Web search uses the web allowance. Your defaults stay in Settings.
- Recordings stop at two minutes or 1 MB, and uploaded audio must be two minutes or shorter. Audio and transcript copies remain in Recovery on this device for retry/download.
- Only audio you submit for transcription and content you send to AI go to OpenAI; saving ordinary notes does not send them to OpenAI.
- Everything in your library works offline, pictures included. AI, saving a link, sync, and pictures that aren’t on the device yet need a connection.

### Meaning and My Words

Select a word or phrase you don't understand and tap **Meaning**. A small card explains it in simple English, right beside the text. The word is saved for you with a light underline, so tapping it later shows the same meaning without asking AI again. Every saved word is listed in **Notes → My Words** with its meaning, the sentence it came from and the book, beside the word cards you make with **Look up → Add to my words**. Tap one to go back to that spot. Until you read past the place you had reached, Paperdesk keeps that later place, and **Back to where you were** stays; **×** (Stay here) makes where you are your place. The card and the list say that an explanation was written by AI.

Meaning needs AI switched on, AI set up on your Paperdesk server and a connection. It follows **Settings → Privacy** like the rest of the AI: it sends the words, their sentence, part of the paragraph and the title, never the whole book, and with **My selection** only the words under their heading or title. For an item you keep away from AI nothing is sent; **Look up** still asks the dictionary. Each new lookup counts towards the Quick daily limit. AI can be wrong, so check a meaning that seems odd. Saved words sync, export and restore with your library.

## Protect your library

Use **Settings → Backup and storage → Export everything (JSON)** regularly, or **Back up now** in the sidebar. Export includes articles, highlights, notes, Trash and versions; raw audio must be downloaded separately from Recovery. The original files you added (EPUB, PDF, Word) are not in it: keep your own copies, because larger pictures come from them. A library too large for one file comes out in several parts, each imported like any backup. Import merges data and creates a safety snapshot first. The app retains up to five automatic local snapshots, subject to storage limits; they hold no item texts, which stay with the items.

**Automatic sync is optional.** Sync shares edits and deletions, including Trash. It cannot replace an independent backup. Browser data removal, private browsing cleanup, device loss, or a different browser profile can remove or hide your library. Persistent storage helps against browser eviction but is not a separate backup. Keep exported files outside the browser.

Existing local library data is preserved. Old cloud-only data is not downloaded; import an existing backup if needed. Retired database environment variables are ignored and old device keys are no longer transmitted.

## Third-party services

Paperdesk uses the following services depending on your settings.

- **Optional sync** sends your library over HTTPS to your private backend. The server can read the compressed data. Recordings, device settings and local recovery history stay on the device.

- **Article links:** the server downloads the page you ask it to import (public addresses only, robots.txt obeyed unless `ROBOTS_MODE=ignore`).
- **Find a free copy (`/api/free-copy`):** when saving a link fails, the server may send the link to **archive.org** (Wayback Machine availability lookup, then the archived page), and a DOI to **Unpaywall** (`api.unpaywall.org`) together with the contact email in `UNPAYWALL_EMAIL`. Without that variable Unpaywall is skipped. If you allow it, a last-resort OpenAI web search sends the title and link to OpenAI.
- **OpenAI:** only content you send to AI and audio you submit for transcription. New articles are not sent for sorting unless you switch on **Settings → AI and privacy → Sort new articles with AI** (libraries that sorted this way before keep doing so) or press **Suggest these with AI** for one item. Files you upload are never sent for sorting by themselves. The same page decides how much of an article a question may send: the article, the part around where you are, or only the words you select.
- **Keep an item away from AI:** open the item’s page, choose **Edit** and switch on **Keep away from AI** (or use the link in its **Ask AI** panel). Its text, highlights and notepad are then never sent, whatever the other settings say. The choice syncs to your other devices.
- **Pictures in articles:** the server downloads the pictures of what you save or open, and the app keeps them on your device (500 MB at most; see **Settings → Backup and storage**). Their sites then don’t see when you read. A picture that isn’t kept loads from its own site.
- **Typefaces** come with the app, so no font service is contacted. Their licences are in [public/typefaces.txt](./public/typefaces.txt).
- **Open-source software:** the build lists every package in the app’s pages and web workers, with its licence, in `licences.txt` (linked in **Settings → Backup and storage**). The server’s packages are checked but not listed. The build stops when a package is shared under terms that don’t suit an app that may be sold (`scripts/licences.mjs`).

## Local API protection and usage limits

The built server binds to `127.0.0.1` and accepts only its localhost/loopback Host header. Paid APIs reject cross-origin browser requests; no login or manual secret is required. For public hosting use the separate Railway backend entry and private-access setup in DEPLOYMENT.md; never expose the local-mode server through a public proxy.

In **Settings → AI and privacy**, choose a model for Quick, Deeper, web search, automatic sorting and dictation. Save the presets and an optional USD monthly budget. The spending panel shows estimated costs by model. Use **Set starting credit balance** to enter your current [OpenAI balance](https://platform.openai.com/settings/organization/billing/overview). Update this amount after top-ups, expiring credits or charges outside Paperdesk. No OpenAI administrator key is needed.

Estimates begin with calls made through this version of the server. They use reported token counts, search calls and transcription usage at [standard rates](https://developers.openai.com/api/docs/pricing). Missing usage, network interruptions, pricing changes and discounts can cause differences. Check [OpenAI usage](https://platform.openai.com/usage) for actual charges. Monthly spend resets at 00:00 UTC on the first day. The credit estimate carries over. Local and hosted servers keep separate totals.

In **Settings → AI and privacy → Daily request limits**, edit Quick, Deeper, Web search and Voice, then click **Save daily limits**. Changes apply to the next request on every device using that backend. Set a category to 0 to block it. Editing the limits keeps today’s usage intact.

Daily OpenAI attempt counters persist in the ignored `.reader-data/usage.json` file. Limits default to 80 Quick, 5 Deeper, 4 web searches and 20 voice attempts per UTC day. Failed provider requests and retries count too. This is a request allowance, not a dollar spending cap. Restarting preserves the counts. Corrupt/unwritable usage storage blocks paid calls instead of resetting limits.

Use one server at a time. If a crash leaves `usage.json.lock`, Paperdesk reclaims it automatically once it is 30 seconds old; servers also wait for in-flight usage writes before shutting down. Keep `usage.json` to preserve today's counts. No notes, recordings or API keys are stored in that usage file.

## Checks

Sync and hosted tests start temporary PostgreSQL clusters on loopback. Install PostgreSQL 15 or later with `pg_config` on PATH and run the tests as a regular user. These tests never connect to your Neon project.

```sh
npm run check              # typecheck, unit tests, service-worker and Vercel build tests, frontend + backend builds
npm run test:integration   # built local server
npm run test:hosted        # built Railway entry
```

CI (`.github/workflows/ci.yml`) runs these, plus `npm run build:vercel` with a placeholder backend origin, `npm audit --omit=dev --audit-level=high`, and the two browser checks below.

Two checks go through the built app in a real browser. `npm run test:browser` reads the way a person does, from the setup questions to the flashcard on the next day. It also checks that highlights stay on their words in every typeface and size, that a book of 250,000 words doesn’t hold up a slow phone, and that every screen can be used with a screen reader and a thumb. `npm run test:offline` saves an article, takes the connection and the server away, and checks that the library, pictures, highlights and notes still work. Both need Playwright (`npm install --global playwright`) and are skipped without it.

The integration check exercises the actual built local server without a cloud database or a real OpenAI key. Transcription tests mock OpenAI; a real microphone/provider check requires your own key.
