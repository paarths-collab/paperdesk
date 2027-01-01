# Paperdesk local contracts

## Runtime and access

`npm start` serves `dist/` and the built Node API on loopback only. `npm run dev` uses the same API in Vite. The local runtime needs no cloud database, account, device key or deployment. Hosted API access uses a private bearer key, not an account. `LOCAL_ONLY` and the local usage-file path are supplied by the local server, not the browser. Old database credentials are excluded from the API environment allowlist.

The local API checks loopback request hostname, Origin, Referer and Fetch Metadata. Cross-origin/cross-site browser requests cannot invoke paid features. The built static server also validates its exact Host/port, denies dotfiles and serves only `dist/`. OpenAI credentials are server-only. The hosted Railway entry forcibly disables LOCAL_ONLY, requires a private key and a server-only NEON_DATABASE_URL, and binds to PORT on 0.0.0.0. Vercel serves only frontend assets and proxies /api paths to Railway. Hosting instructions are in DEPLOYMENT.md.

## Local data and notes

The canonical IndexedDB remains `reader-local`; existing on-device data is not cleared. Collections (`src/lib/db.ts`, version 7): `docs`, `folders`, `notes`, `highlights`, `positions` and `settings`; for learning and habits `cards`, `tasks` (actions and habits), `sessions` (sittings), `bookmarks`, `feeds`, `presets` and `kept` (small results worth keeping, such as a recap, by item, kind and key). `contents` holds the text of items over 200,000 characters, so that the library opens without reading whole books; `files` holds original EPUB and PDF files. Opting into sync enables the outbox and sends library changes to the private backend. Previous local account stores can still be migrated without deleting the source.

Rules for anyone who changes the code:

- Every change goes through `src/lib/repo.ts` or `src/lib/study.ts`, in one transaction with the outbox. They stamp `updatedAt`, soft-delete (`deleted: true`) and keep versions. Nothing drops, rewrites or migrates rows that exist, except an added index or field with a default.
- The HTML of an item never changes for the sake of a highlight. A highlight is a pair of offsets into the item’s text with the 32 characters before and after, and it is painted with the CSS Custom Highlight API. That is what keeps it on its words when the typeface, the size or the layout changes.
- `settings` belongs to a device and isn’t synced. The choices that belong to the person (what colours mean, the daily goal, the learning plan, the setup answers, what AI may see) also travel as `kept` rows named `library:settings:<key>`.
- An item with `noAi` is kept away from AI: nothing of it, not even its title, may be in a request. `src/reader/aiHelp.ts`, `src/lib/aiContext.ts` and `src/lib/once.ts` see to it.
- A day starts at 4 in the morning (`src/lib/recall.ts`).
- What keeps the app quick on an old phone: a `::highlight()` rule never has a page colour in front of it (`src/reader/markRules.ts` holds the ones of the colour in use, because the browser tries every such rule on every element); long lists grow as someone scrolls (`ShowMore` in `src/ui/common.tsx`); a list that shows only titles asks for `docTitles()`, never for whole articles; and what isn’t needed for the first page (the notes editor, the PDF reader, the page cleaner) is loaded when it is first used.

Standalone notes have an empty `docId`; article notepads reference an article. The rich editor autosaves locally and keeps recovery versions. A stale editor save creates a recovered note instead of overwriting newer content. `#/notes?new=1` creates an unsaved personal draft; typing persists it. Empty drafts are not added to the library.

A saved word is a highlight row with an optional `lookup: { meaning, sentence }`; `note` remains the reader's own text. The My Words view also lists cards of kind `word`. `listHighlights`, `allHighlights`, library search, daily highlights, insights, coach, the map of ideas, exports to other apps and pictures to share leave words out; `listWords` and `allWords` return only words. The Markdown file of highlights and notes, complete backups and restores, sync, Trash and recovery keep them, and **Delete for good** leaves no meaning or sentence on any device. Versions of the app from before this field (and from before unknown fields were carried along) drop it when they sync. A device updating from one has a sync cursor without `all`, so its next sync reads the library once from the start and fills in what its rows don't mention, without changing anything else in a row or replacing unsent edits. A meaning is lost for good only if an old version edits the word and uploads it.

One thing that was deleted for good can come back, and this is meant. A version of the app from before this one, as it is on `main`, kept the earlier versions of such a row without recording which side had lost a clash. When a device updates and reads the library once again, it can’t tell which of those earlier versions hold words that were never sent anywhere, so it keeps the words of all of them as notes called “Recovered: …” (`fill` and `rescueLosers` in `src/lib/syncEngine.ts`). A remark that had been deleted for good can therefore reappear as such a note. Losing unsent words would be worse than showing deleted ones once more; the note can be deleted again.

The Meaning button goes through `askMeaning` (`src/reader/meaning.ts`), which reads the item and the settings again at the moment of sending: nothing is sent while AI is off, the item is kept away from AI (or that isn't known yet), or there is no connection. With **My selection** only the selected words go, under their heading or title.

Trash preserves content. Backup import validates input and creates a safety snapshot before changes. Local recovery retains up to 25 versions per item and five snapshots within size limits. JSON exports include Trash and revisions, with checksums for corruption detection rather than encryption/authentication. Raw dictation audio is not included in exports.

## Server routes

- `/api/health`: liveness only, no credentials.
- `/api/access`: validates hosted private API keys without calling OpenAI.
- `/api/sync` exchanges changes with Neon Postgres through the private backend. The server checks the library ID and the revision of each write. Localhost forwards authenticated changes only to the configured HTTPS site.
- `/api/library`: 410 with `available:false` and `localOnly:true` for legacy clients.
- `/api/fetch`: bounded article extraction with redirect/DNS SSRF checks.
- `/api/picture`: one picture of a saved article, which the app keeps for reading offline. The same checks, signed in and with the app's own `x-paperdesk: 1` header (403 without). Only JPEG, PNG, GIF, WebP and AVIF up to 4 MB, by their content; 120 a minute at most (429 with `retry-after`).
- `/api/ai`: bounded text AI requests, server-selected model/limits, streamed answers.
- `/api/ai/usage` returns daily usage and AI availability.
- `/api/ai/settings` requires the same access as the library. GET returns the server key status, supported presets in use, optional budget and credit estimate, and this UTC month's per-model totals. POST accepts the complete preferences object or a separate `{creditCents: number | null}` update. Unknown keys, unsupported models and invalid amounts are rejected. Neither endpoint returns the OpenAI key.
- `/api/free-copy`: public-article lookup. It contacts archive.org (Wayback availability and snapshot) and, when `UNPAYWALL_EMAIL` is set and a DOI is given, Unpaywall (the DOI and that email are sent). Optional last-resort OpenAI web search only when the client allows AI.
- `/api/transcribe`: bounded raw audio; the server builds multipart for OpenAI.

Voice supports WebM, MP4/M4A, MP3, Ogg, WAV and FLAC, up to 3 MiB. Browser recordings stop at two minutes. Recordings are retained locally before upload; completed transcripts are retained before editor insertion. Closing a note stops its microphone and prevents insertion into a different note. Failures leave recoverable audio/text.

## Paid usage

The server keeps AI preferences, the estimated credit balance and per-model aggregates in Neon’s `reader_ai_state` row or locally beside the usage file at `.reader-data/usage.json.ai.json`. The accounting record excludes request text, responses, recordings and keys. Estimates use integer billionths of a US dollar and reset monthly except for the remaining credit estimate. Missing receipts are marked unpriced. Losing a cost write after a paid request logs a warning and preserves the answer.

OpenAI is optional. Both voice and text limits are claimed before the provider request, using atomic daily counters in Neon on Railway and `.reader-data/usage.json` locally. Local file writes use an exclusive lock, temporary file, fsync and atomic rename. Concurrent local requests cannot claim the same allowance. Restarting reads the same file; UTC rollover resets counters. Missing configured storage, malformed contents, and lock/write failures block payment. A lock left by a crash is reclaimed once it is older than 30 seconds. No library data or key is stored in this file.

## Boundaries

Paperdesk does not encrypt browser data or sync it by default. Keep independent backups. Each browser profile/origin has its own library; clearing site data removes it. New downloads and OpenAI need internet. A phone cannot access this computer's localhost. Both devices can sync through the same hosted backend.

## Frontend delivery

The page loads no inline script: the first-paint appearance script is `public/boot.js`, a blocking classic script that must stay in step with `src/reader/appearance.ts`. This is what lets the hosted frontend send `script-src 'self'`. Typefaces come with the app (`src/fonts.css`): the service worker installs those both looks start with, and keeps the others when they are first used. Copies of pictures are in a cache of their own (`paperdesk-pictures`) that updates leave alone. On Vercel, security headers, the CSP, `Cache-Control` for `/assets/*` and `sw.js`, and the single-page fallback are defined in `scripts/build-vercel.mjs` (the Build Output `config.json`), not `vercel.json`. A missing `/assets/*` file is a 404, never `index.html`. The service worker (`public/sw.js`) does not cache HTML answers for assets, and an older worker does not overwrite the cached `index.html` while a newer worker is waiting.
