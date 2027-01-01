# Neon Postgres, Railway backend and Vercel frontend

Paperdesk keeps offline copies on your Mac and phone. Railway reads and writes one shared library and daily AI usage counters in Neon. Vercel serves the frontend and forwards API calls. The hosted site requires a single Paperdesk password. Localhost opens directly.

## 1. Prepare Neon and your Paperdesk password

Create a dedicated database in a Neon project near your Railway service. In **Connect**, select the database and role, enable **Connection pooling** and copy the full PostgreSQL connection string. Keep the TLS options. Add it to **Railway → backend service → Variables** as `NEON_DATABASE_URL`. Keep this secret out of Git, Vercel, browser settings and all `VITE_*` variables. The role needs permission to create tables in the selected schema. Paperdesk creates its tables automatically.

See the [Neon connection guide](https://neon.com/docs/connect/connect-from-any-app) for the connection dialog.

### Upgrading an existing Railway volume

Skip this section for a new deployment. If you have already synced to SQLite, export a backup on each device, stop the old backend and back up the volume. Keep the same private key and attach the old volume for the **first** launch with an empty Neon database. Paperdesk imports `library.sqlite` and today's `usage.json` counts in one transaction. It preserves the library ID and revisions and leaves the old files intact. Verify the data on both devices before detaching the volume. Keep the backup. Later starts never overwrite an initialized database from SQLite. A conflicting library ID or newer SQLite cursor blocks startup.

### Paperdesk password

Run these commands from the repository root.

```sh
npm ci
npm run setup:hosted
```

This creates `.reader-data/hosted-access.env`, ignored by Git and excluded from both hosting uploads. Open that file locally and copy its `READER_ACCESS_KEY` into Railway Variables. Do not put it in a frontend environment variable. The command keeps an existing key unchanged. This value doubles as your Paperdesk password. Keep it in a password manager. New installations generate 86 random URL-safe characters. Earlier generated 43-character keys still work.

## 2. Railway: deploy the backend

Choose **Deploy from GitHub Repo** and select the Paperdesk repository on `main`. For an existing service, check its connected repository and branch in **Settings → Source**. Use `paperdesk-backend` as the service name if you want to follow the CLI examples.

- **Root directory** stays at the default repository root. Clear any previous subdirectory override.
- **Builder** uses the `Dockerfile` at the repository root. Leave custom build and start commands empty. Leave the Railway Config File path unset.
- **Storage** uses Neon. A new installation needs no Railway volume.
- **Replicas** can stay at one for personal use.
- **Health check:** `/api/health`.
- **Networking:** generate a public Railway domain; route to the port assigned by Railway's `PORT` variable. The server binds to `0.0.0.0`.

Add these variables (the template is `.env.railway.example`):

| Variable | Value |
| --- | --- |
| `NEON_DATABASE_URL` | Full pooled connection string from Neon |
| `READER_ACCESS_KEY` | The generated private key from step 1 |
| `OPENAI_API_KEY` | Your OpenAI API key; optional until you enable AI/voice |
| `OPENAI_TRANSCRIPTION_MODEL` | Optional server default for voice, normally `gpt-transcribe` |
| `UNPAYWALL_EMAIL` | Optional contact email for Unpaywall DOI lookups; leave unset to skip Unpaywall. Use an address you are happy to share with a third party. |
| `LOOKUP_CONTACT` | Optional. A web page or email address at which Wikimedia can reach you about word look-ups; it is put in the User-Agent sent to Wiktionary and Wikipedia. Use an address you are happy to share. |

Open **Settings → AI and privacy** on a connected device to choose models, set a monthly tracking budget and enter your current [OpenAI credit balance](https://platform.openai.com/settings/organization/billing/overview). All devices using the same Railway backend share these settings and estimates in Neon. A Mac running its own localhost backend has separate AI settings and totals even when the library syncs. Leave the voice picker on Default to use the server variable.

Change the daily Quick, Deeper, Web search and Voice allowances in **Settings → AI and privacy → Daily request limits**. Select **Save daily limits** to apply them on this server without redeploying. Set a category to 0 to block it. Existing `AI_LIMITS` and `VOICE_LIMIT` values serve as initial defaults until the first save. New deployments can omit both. Today's counts stay intact and reset at midnight UTC.

Paperdesk enforces daily request limits. The monthly budget only tracks spending. Check [OpenAI usage](https://platform.openai.com/usage) for actual charges. Changing to a more expensive model affects future calls, including automatic sorting. Model access depends on your OpenAI project. The OpenAI key stays on the server, and the private Paperdesk access key grants permission to change these settings and use the paid features.

### Another AI service instead of OpenAI

A model on your own computer (Ollama, LM Studio, llama.cpp) or another service that speaks OpenAI’s form can answer instead. These are settings of the server, read from its variables (or `.env.local`); nothing the app sends can change where requests go.

| Variable | Value |
| --- | --- |
| `AI_BASE_URL` | The service’s address up to `/v1`, such as `http://localhost:11434/v1` (Ollama), `http://localhost:1234/v1` (LM Studio), `http://localhost:8080/v1` (llama.cpp) or `https://openrouter.ai/api/v1`. Blank keeps OpenAI. Plain `http` is accepted only for this computer or your own network. |
| `AI_API_KEY` | Optional. `OPENAI_API_KEY` is never sent to this address. |
| `AI_MODEL_QUICK` | Required: the model’s name as the service knows it. |
| `AI_MODEL_DEEPER` | Optional; the Quick model when blank. |
| `AI_NAME` | What the app calls the service, such as `Ollama on my computer`. |
| `AI_FORM` | `chat` or `responses`. Blank: Chat Completions first, Responses if the service has no such address. |
| `AI_CONTEXT_CHARS` | How much quoted text a question carries at most. Blank: 12000 for a local address, as for OpenAI otherwise. An answer says when the model saw only a part. Give the model a context window to match (in Ollama, `OLLAMA_CONTEXT_LENGTH`). |
| `AI_VOICE_URL`, `AI_VOICE_MODEL` | A transcription server that speaks OpenAI’s form (`/v1/audio/transcriptions`). With `AI_BASE_URL` set and no voice server, recordings are not turned into text on the server. |

With another service there is no web search and no price estimate, and nothing is sent to OpenAI except by the paid voice, if you turn it on. A backend hosted on Railway can't reach a model on your computer through `localhost`; run Paperdesk locally for that.

### Optional Hermes reading coach

Follow the [Hermes gateway setup](docs/hermes.md). Give the Paperdesk backend a private, single-reader Hermes Agent endpoint with tools disabled. Set `HERMES_BASE_URL` ending in `/v1`, a matching `HERMES_API_KEY` and optionally `HERMES_MODEL` on the backend only. Each accepted request uses the Quick allowance. The Hermes model provider handles any billing separately.

### The paid voice

`SPEECH_MODEL` offers OpenAI’s voices for listening and for “Two people talk about it”. It needs `OPENAI_API_KEY`, is off in the app until someone switches it on, and `SPEECH_LIMIT` (default 400 requests, about a sentence or a line each, a day) caps it. As of December 2026 OpenAI has announced that `tts-1`, `tts-1-hd` and `gpt-4o-mini-tts` stop working on 6 January 2027; the replacement is `gpt-realtime-2.1-mini`, which Paperdesk speaks to over its realtime connection ([deprecations](https://developers.openai.com/api/docs/deprecations)). A realtime voice is a conversational model, so it may now and then say a word differently from the page. It costs roughly US$0.25 for 10 minutes of sound ([pricing](https://developers.openai.com/api/docs/pricing)).

Railway supplies `PORT`. Leave it and `LOCAL_ONLY` unset. Paperdesk requires the exact name `NEON_DATABASE_URL` for hosted storage. A generic `DATABASE_URL` is ignored.

For a local upload, leave the service root directory at its default. From the repository root, sign in and select the project and production environment you just created. Confirm the target before uploading.

```sh
npx --yes @railway/cli login
npx --yes @railway/cli link
npx --yes @railway/cli status
npx --yes @railway/cli up . --path-as-root --service paperdesk-backend
```

`railway link` lets you choose the project, environment and backend service. This does not require a Git commit or GitHub push.

Once healthy, copy the backend's HTTPS origin, for example `https://paperdesk-backend-production.up.railway.app` (use your actual generated domain).

## 3. Vercel: deploy the frontend

Create/import a separate project named `paperdesk` (or another available name).

- **Root Directory** stays at the default repository root (`./`). Clear any previous subdirectory override.
- **Framework Preset:** **Other**.
- **Node.js:** **24.x**.
- **Install command:** `npm ci` (already in `vercel.json`).
- **Build command:** `npm run build:vercel` (already in `vercel.json`).
- **Output Directory:** leave the override **off**. The build emits Vercel's Build Output API at `.vercel/output`; do not set this to `dist`.

Add this Vercel environment variable for Production (and Preview if you use previews):

```dotenv
RAILWAY_API_ORIGIN=https://YOUR-BACKEND.up.railway.app
```

Use only the HTTPS origin, with no `/api` path. **Keep the Neon connection string, OpenAI key and private access key on Railway only.** The build stops if the backend origin is missing or invalid.

For local source upload without Git:

```sh
npx --yes vercel login
npx --yes vercel link
npx --yes vercel project inspect --non-interactive
# Verify the project, then enter just the Railway HTTPS origin when prompted.
npx --yes vercel env add RAILWAY_API_ORIGIN --environment production
npx --yes vercel deploy --prod
```

The build copies only public frontend assets into `.vercel/output/static` and creates API proxy routes to Railway. It creates no Vercel backend functions. API responses are not cached, while hashed frontend assets are cached for a year (`immutable`) and `sw.js` is always revalidated.

Headers are defined in `scripts/build-vercel.mjs`, which writes `.vercel/output/config.json`. Vercel uses that file as the routing configuration for the prebuilt output, so `vercel.json` deliberately holds only the build and install commands; add headers there and they will not take effect. Every response carries a Content-Security-Policy (`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob: https:; connect-src 'self'; worker-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`), `X-Content-Type-Options`, `Referrer-Policy: no-referrer` and `X-Frame-Options: DENY`. The build fails if `dist/index.html` contains an inline script (the first-paint script is the file `public/boot.js`). A missing `/assets/...` URL returns 404 rather than the app page.

Typefaces are part of the build: no font service is contacted, and they work offline.

Vercel proxies requests under the same frontend origin. The backend accepts a verified browser session or the private bearer key used by the local sync bridge.

## 4. Sign in

Deploy Railway first and Vercel second. Keep the existing Neon project, branch and connection string. The backend creates the `reader_sessions` table automatically alongside your library. There is no separate account provider to configure.

Open your production HTTPS address and enter **only the value** of Railway’s `READER_ACCESS_KEY`. Use that password on both devices. Keep the Neon and OpenAI credentials separate. Old setup URLs no longer sign you in. Update any installed copies of the app and close old tabs before using this version.

- Signing in needs a connection, and every page load asks the server whether the session still holds. When the server can’t be reached, its last answer counts: the library opens without a connection until the session would have ended. It never opens after a refusal or after signing out, and it asks again as soon as there is a connection. A device you remember keeps that date after the browser closes; otherwise it is gone then, like the session.
- A session that was ended elsewhere, or by a new password, therefore stays open on a device without a connection until its date, and closes at the first contact.
- The browser gets a Secure, HttpOnly, SameSite=Strict cookie. The default session lasts up to 12 hours. **Remember this device for 30 days** keeps a persistent cookie for that period; a remembered device is given a new 30 days when used with less than three weeks left. A sign-in that ends on its own says so on the sign-in screen. Only a keyed digest and expiry are stored in Neon.
- **Settings → Sync → Sign out** revokes that browser session. Without a connection the library closes at once, and the server ends the session as soon as it can be reached. Signing out leaves offline copies in browser storage, including unsynced work. Use only trusted devices. Anyone with access to your unlocked browser profile could inspect that storage.
- Public visitors can still see the sign-in screen, static assets and health check. This change does not hide GitHub deployment records.
- The password also grants direct access to sync and paid APIs. Anyone with a previous setup link has the password. Rotate it if shared.

### Optional localhost sync

If your Mac uses localhost, run the following with your own production URL to configure the local server, then restart it. Skip this if both devices use the hosted site.

```sh
npm run setup:hosted -- https://YOUR-FRONTEND.vercel.app
```

### Rotate the password

1. Rename `.reader-data/hosted-access.env` to `.reader-data/hosted-access.old.env` locally.
2. Run `npm run setup:hosted` for a fresh key. Include the production URL as above if using localhost sync.
3. Replace `READER_ACCESS_KEY` in Railway Variables with the new value and redeploy Railway. All previous sessions stop working against the updated backend. Keep the same Neon connection string.
4. Sign in again on each hosted browser. Restart the local server if used. Confirm a successful sync before discarding the old password and any obsolete setup links.

If the OpenAI key was exposed as well, revoke it in the OpenAI dashboard and set a new `OPENAI_API_KEY` in Railway.

## Following sites and free books

Both work through your server, for signed-in people only, and store nothing on it.

| Variable | Value |
| --- | --- |
| `READER_CONTACT` | An e-mail address or a web page where you can be reached. It is put in the `User-Agent` of requests for feeds and books. Project Gutenberg, Open Library and Wikisource ask for one: without it Paperdesk doesn’t call them, and sends the person to the book’s own page, to download it and choose the file in Paperdesk. |
| `CATALOGUE_PRIVATE_HOSTS` | Optional, and only for a Paperdesk you run at home. A comma-separated list of exact hosts, such as `nas.lan:8080, 192.168.1.5`, whose book catalogues may be reached although they are on a private network. |

`CATALOGUE_PRIVATE_HOSTS` has a risk: everyone who can sign in to this Paperdesk can then ask the server to read anything those hosts serve. List only your book server, with its port, and leave the variable unset on a server that others use. A Paperdesk on the internet can’t reach a server in your home.

Books from Project Gutenberg are free. **No paid feature may ever stand in front of them.** “Project Gutenberg” is a registered trademark: a paid or renamed service that hands out these books must follow [their licence](https://www.gutenberg.org/policy/license.html), so leave the licence text inside each book and don’t use the name as your own.

arXiv asks for one request every three seconds. Paperdesk queues them in each server process; on a host that runs several copies at once (such as serverless functions), the pace is per copy.

## 5. Connect the Mac and phone

1. On the Mac, use **Settings → Backup and storage → Export everything (JSON)** before the first merge. Keep this file outside the browser. Download raw recordings separately if needed.
2. **If you already saved readings on localhost**, keep the original browser, hostname and port. After configuring localhost sync in step 4, restart that local Paperdesk server. It forwards sync requests to the deployed HTTPS site. The local library can keep using this address. If starting fresh on the hosted site, sign in on your Mac.
3. On the hosted site, signing in with **Keep this device in sync with my library** ticked turns sync on. On localhost, go to **Settings → Sync → Turn on sync**. Wait for the last successful sync time in **Settings → Sync**.
4. Sign in on your phone the same way. Use the same browser profile on each device for future visits. A standalone home screen app may need its own setup.
5. Open Paperdesk on both devices. Add a note on one and a highlight on the other. Check that both changes appear within about 20 seconds. **Sync now** requests an immediate check. The Mac can be off while your phone uses the hosted site.

### Updating a device that already syncs

Deploy the backend first (see above), then update each device.

1. When Paperdesk says **Update available**, tap **Reload**. Do this on every device before you save your first word.
2. Close all other Paperdesk tabs. Reload only updates the tab you press it in.
3. Open Paperdesk on each device and wait for the last sync time to update. The first sync after the update downloads the library again once, so it can take longer than usual.

An older copy of the app may not know about meanings and can drop them on its own device. The updated app fetches them again when it syncs. If an older copy edits a saved word itself, that meaning can be lost for good.

After the update, a note called “Recovered: …” may appear in Notes holding a remark you had already deleted for good. The older version did not record which of two clashing versions had lost, so the app keeps them all rather than risk losing words that only one device had. If you don’t want it, delete the note for good.

### What gets shared

Paperdesk sends articles and the text of books and documents, folders, standalone notes, article notepads, highlights, saved words with their meanings, flashcards, actions and habits, reading sessions, bookmarks, presets, kept answers, reading positions, the hearts on Home and Trash. Of the settings it shares what is yours rather than the device’s: what the colours mean, the daily goal, the learning plan, the setup answers and what AI may see. The other settings, original EPUB and PDF files, copies of pictures, recordings, transcript recovery copies, local version history and snapshots stay local. (On a second device, pictures from a book come back once you add the same file there.) Edits queue while offline and resume on reconnect or next launch. Keep the app open until the last sync time updates before relying on a change elsewhere.

A server revision guards each item. When two devices changed the same item before syncing, changes to different fields are both kept, remarks on one highlight stand one under the other, tags and answers are put together, and **Keep away from AI** stays on unless it was switched off. Where both changed the same thing otherwise, one version counts (for items, highlights, notes and folders the first one accepted, for the rest the later one) and the other is kept under **Recovery** on the editing device. A conflicting note body also becomes a separate recovered note. A field that an older version of Paperdesk doesn’t know is left as it was. Changes to independent items merge. Deletions and restores propagate, so keep independent exports. Each item must fit within 24 MiB of JSON and 4,000,000 base64 characters after compression. Oversized items remain local with a warning.

Devices use HTTPS. Railway uses verified TLS for Neon. Paperdesk stores compressed content that the backend can read, without end-to-end encryption. Only connect devices you control. Paperdesk checks the library ID and cursor to detect an unexpected empty or older database. If this check fails, preserve your local copies and reconnect Railway to the correct Neon database and branch before resuming.

Verify:

1. Railway `/api/health` returns `{ "ok": true, ... }`.
2. The frontend `/api/health` returns the same JSON, not the app's HTML.
3. `/api/ai/usage` without the private key returns 401. After signing in, Settings can load usage. Confirm sign-out returns to the password screen even after refreshing.
4. Create a personal note, refresh, and confirm it remains. Import an article and add a highlight.
5. With the OpenAI key configured, dictate a short disposable test note and verify the text. This makes a billed request.
6. Export a backup from the deployed app.
7. Check headers on the deployed frontend: the page response has `Content-Security-Policy`; `/assets/<any built file>` has `Cache-Control: public, max-age=31536000, immutable`; `/assets/does-not-exist.js` returns 404 (not HTML); `/sw.js` has `Cache-Control: no-cache`. In the browser console there should be no CSP violations.
8. `/api/free-copy` sends article links to archive.org and, with `UNPAYWALL_EMAIL` set, DOIs and that email to Unpaywall; leave the variable unset if you do not want that.
9. An unauthenticated POST to `/api/sync` should return 401. After both devices sync, restart the backend and verify the shared library remains accessible.

Looking up a word (`/api/lookup`, signed-in people only) sends the word, and nothing else, to `en.wiktionary.org` or to Wikipedia in the text’s language. Their text is shown with its source and the CC BY-SA 4.0 licence. Answers are kept in memory for an hour and the server asks at most 30 times a minute. Each person can switch look-ups off in Settings → AI and privacy.

## Optional: newsletters by email, and other apps

Without any of this, saved letters (.eml) are added as files, and everything else works. Letters sent to an address
pass through the mail provider and your server before they reach your device, unlike the rest of Paperdesk. The server
keeps the letter untouched until a device has it (30 days at most) and writes no address, subject or text to its logs.

Set these on the Railway service:

| Variable | What it is |
|---|---|
| `MAIL_DOMAIN` | The domain your addresses end in |
| `MAIL_PROVIDER` | `cloudflare`, `resend` or `postmark` |
| `MAIL_INBOUND_SECRET` | The secret shared with the mail service |
| `MAIL_API_KEY` | Resend only: its API key, to fetch each letter |
| `READER_SECRETS_KEY` | 32 or more random characters; locks Telegram and Discord tokens and the addresses and secrets of messages sent out. Without it, or with a shorter one, those are not offered |

The mail service posts to the Railway host itself (`https://…up.railway.app/api/mail/in`), not through Vercel, which
takes at most 4.5 MB. Letters over 10 MB are refused.

- **Cloudflare, with a domain of its own.** Free to receive; follow `services/mail-worker/README.md`. Records (MX, SPF,
  DKIM) are added by Cloudflare's Email Routing. A domain that receives mail elsewhere can't be shared.
- **Resend, without a domain.** Its ready address `…@<id>.resend.app` needs no records. Free plan: 100 letters a day and
  3,000 a month, sent and received together. Set `MAIL_DOMAIN=<id>.resend.app`, add a webhook for `email.received` to
  `/api/mail/in`, and put the webhook's `whsec_…` secret in `MAIL_INBOUND_SECRET`.
- **Postmark.** Inbound needs a paid plan beyond 100 letters a month. It signs nothing: give the webhook the address
  `https://paperdesk:YOUR_SECRET@your-server/api/mail/in` and switch on "Include raw email content".

Prices and limits were read in December 2026; check them again. None of the three has been tried with a real account.

Sending things in and out (keys, the highlight feed, webhooks, Telegram, Discord) needs no setting beyond the above;
see `docs/connect.md`.
## Optional: “Choose from Dropbox” and “Choose from Google Drive”

Neither is needed. Without them, the device’s own file window shows Dropbox and Google Drive when their app is installed, and share links to files in Dropbox or to Google Docs can be pasted into Add. Each button appears only once its variables are set on the Railway service. Paperdesk asks no fee for either, and neither service stated one for this use when this was written; check their current terms.

Both are built against stand-ins and have not yet been tried with real accounts.

### Dropbox

**Before you set this up:** the button opens a page of your Paperdesk that runs Dropbox’s own script. That page is at the same address (origin) as the app, so the browser does not keep the script away from what the app holds there: while the page is open, Dropbox’s code could read the library on that device and call your server as you. A separate address for it is not possible here. Set `DROPBOX_APP_KEY` only if you trust Dropbox with that; without it there is no button and the script is never loaded.

1. In the [Dropbox App Console](https://www.dropbox.com/developers/apps), choose **Create app**, then **Scoped access** and **App folder** (the narrowest choice; Paperdesk only uses the Chooser).
2. On the app’s **Settings** page, under **Chooser / Saver / Embedder domains**, add your Paperdesk’s domain (for example `paperdesk.example.com`, without `https://`).
3. Copy the **App key**. It is public. Set `DROPBOX_APP_KEY` on Railway to it and redeploy.

A new Dropbox app is in development status, which is enough for your own use. For other people, apply for production on the same page.

### Google Drive

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project and enable the **Google Drive API** and the **Google Picker API**.
2. Under **Google Auth Platform**, fill in the app name (“Paperdesk”), a support email and your contact email, and add the scope `https://www.googleapis.com/auth/drive.file` (only the files you pick).
3. Create a client of type **Web application**. Authorised JavaScript origin: `https://your-paperdesk-domain`. Authorised redirect address: `https://your-paperdesk-domain/pick/google.html`.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on Railway and redeploy. The secret stays on the server.

While the Google app is in testing, only the accounts you list as test users can use it. Before it is open to everyone, Google asks for a domain you have verified, a home page, a privacy policy, and a brand check. In the app and on those pages write “Google Drive” in full; Google does not allow the name to be changed or shortened.

## Local checks and troubleshooting

Install PostgreSQL 15 or later with `pg_config` on PATH for the test suite. Run checks as a regular user. The tests use disposable loopback databases with generated passwords. They never use your live database.

```sh
npm run check
npm run test:integration
npm run test:hosted
RAILWAY_API_ORIGIN=https://paperdesk-backend.example.com npm run build:vercel   # placeholder origin
```

CI runs the same steps plus `npm audit --omit=dev --audit-level=high` and the two browser checks.

`test:integration` checks the local server. `test:hosted` checks the built Railway entry, legacy import, concurrent edits and restarts without a real OpenAI key. Script tests check Vercel routing and that local secrets and backend files are excluded. `npm run test:browser` reads through the built app in a real browser, and `npm run test:offline` does it without a connection; both need Playwright and are skipped without it. For an optional Docker check, set `NEON_DATABASE_URL` in the shell to a disposable Neon database before running these commands.

```sh
docker build -t paperdesk-backend .
docker run --rm --env-file .reader-data/hosted-access.env \
  -e NEON_DATABASE_URL -p 127.0.0.1:8080:8080 paperdesk-backend
```

Local use remains `npm run build && npm start`, with optional `.env.local` OpenAI settings.

If hosted startup fails, check the private key, Neon connection string, database permissions and any old volume first. Monitor usage in Railway, Neon and OpenAI separately. These files do not provision or purchase a plan.

See [Railway Dockerfiles](https://docs.railway.com/guides/dockerfiles), [Vercel Build Output API](https://vercel.com/docs/build-output-api/v3/configuration) and [Vercel external rewrites](https://vercel.com/docs/rewrites).
