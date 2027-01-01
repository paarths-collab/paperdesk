# Map of Paperdesk at 6dc0253, 2026-12-31

- Platform: a local-first reader for articles, books and documents, for people who find reading hard. The library lives in the browser (IndexedDB); an optional Node/Railway server adds sign-in, sync, AI and fetching · README, 2026-12-31
- Wants to test: Meaning and My Words · from the user, 2026-12-31
- Answers from the user, 2026-12-31: AI replies come from stand-in answers supplied by the test (no real AI key). This check covers one device only: backup, restore and sync of words stay on the map, marked "outside this run".
- Mapped with: Graphify 0.9.139 (code-only, no AI) and a search of the route files
- Found: 22 page routes (plus views chosen by query, such as `#/notes?view=words`) · 40 API endpoint paths · 10 background jobs (9 in the app, 1 on the server) · 10 incoming ways (share target, extension, bookmarklet, file drop, backup import, imports from other readers, mail, keyed items, two chat bots) · other ways in: browser extension, 3 home-screen shortcuts, Jump key, voice commands, operator scripts
- Roles: Reader (localhost without sign-in, or hosted after the Paperdesk password); signed-out visitor (hosted); outside sender (mail, webhooks, keyed requests); server owner (environment and scripts only)
- Not mapped in the graph: `extension/` and `services/mail-worker/` (read by their entry files); `scripts/` (build, test and operator tools); `public/` (read `sw.js` and the manifest only); `docs/`; `dist/` and `.server/` (build output); `.claude/worktrees/` (a separate copy of the repository); `node_modules/`
- On the list: none. There is no `.clickthrough/flows.yaml` yet.

| Part | Ways in | Journeys | P0 | On the list |
|---|---|---|---|---|
| Meaning and My Words | `#/read/:id` selection menu, `#/notes?view=words`, `#/recovery`, `/api/ai`, `/api/ai/usage`, `/api/lookup` | 39 | 14 | none |
| Sign-in, access and sync | `#/login`, `#/settings?section=devices`, `/api/session`, `/api/logout`, `/api/access`, `/api/sync`, sync loop | 12 | 4 | none |
| Adding things | `#/add`, `#/capture`, `#/bring`, `#/books`, file drop, share target, extension, `/api/fetch`, `/api/picture`, `/api/free-copy`, `/api/import/*`, `/api/catalogue*`, slow-link and picture jobs | 14 | 2 | none |
| Library and item pages | `#/inbox`, `#/item/:id`, `#/continue`, folders in the sidebar | 7 | 2 | none |
| Reading | `#/read/:id` (`?at`, `?h`, `?preset`, `?do`), Ways to read, contents, sessions | 10 | 1 | none |
| Highlights and notes while reading | selection menu, highlight card, reader Highlights tab, `#/notes?view=highlights` | 10 | 2 | none |
| Personal notes | `#/notes`, `#/notes/:id`, `#/notes?new=1`, Create menu, `/api/transcribe` | 9 | 1 | none |
| AI help | Ask AI, help button, Paperdesk AI on Home, `/api/ai`, `/api/ai/settings`, `/api/ai/usage` | 10 | 3 | none |
| Listening and voice | reader player, podcast, audiobook, Talk, `/api/speech`, `/api/transcribe` | 6 | 0 | none |
| Practice, learning and insights | `#/practice`, `#/insights`, reading guide, Quick check | 7 | 1 | none |
| Actions and habits | `#/actions`, reminders job, notification click | 3 | 0 | none |
| Home and Explore | `#/`, `#/explore`, Jump key | 4 | 0 | none |
| Following, letters and connected apps | `#/following`, `#/letters`, Settings → Capture, `/api/feed`, `/api/inbox*`, `/api/mail/*`, `/api/in*`, `/api/out/*`, `/api/connect*`, mail worker, letter and feed polls | 7 | 0 | none |
| Map of ideas | `#/map`, `[[` link menu | 2 | 0 | none |
| Hermes coach | ⋯ → Hermes, Guide → Coach, `/api/hermes` | 3 | 1 | none |
| Backup, Recovery and Trash | `#/recovery`, `#/settings?section=backup`, Back up now, backup import, snapshot job | 8 | 3 | none |
| Settings and setup | `#/settings` (6 tabs), `#/setup`, service worker update | 4 | 0 | none |
| **Total** | | **155** | **34** | |

Left over, with the reason: `/api/health` (liveness for the operator, no person uses it); `/api/library` (retired, answers 410 for old clients); `#/not-found` (an error page for a wrong address, no journey of its own); operator scripts such as `setup:local` and `hosted-setup` (server owner only, outside the app).

## Entry points

- Pages (search: `src/ui/router.ts` `SIMPLE` table and `parseHash`, `src/App.tsx` switch, `src/ui/Shell.tsx` menus): `#/` Home · `#/inbox` and `#/library` Library (`?doubles=1` Doubles, `?folder=`) · `#/item/:id` Details (`?tab=`) · `#/add` (`?tab=paste|file`, `?folder=`) · `#/read/:id` reader · `#/notes`, `#/notes/:id`, `?view=highlights`, `?view=words`, `?new=1` · `#/settings` (tabs Appearance, Reading, AI and privacy, Backup and storage, Capture, Sync; 15 `?section=` values) · `#/login` (redirects to the library) · `#/capture` · `#/recovery` · `#/practice` · `#/explore` (old `#/?search=` links lead here) · `#/actions` · `#/insights` (`?day=`) · `#/bring` · `#/setup` · `#/continue` · `#/map` (`?c=`) · `#/letters` · `#/following` · `#/books` · not-found. Sidebar order: Home, Library (folders), Explore, Add; Learning: Notes, Highlights, Practice, Actions, Insights; Settings, Recovery; Backup card. Create menu: Note, Article, Paste text, Upload a file, then Find a free book, Follow a blog or newsletter, From Kindle, Kobo and others.
- Endpoints (search: `worker/index.ts` `handleRequest`, sub-routers in `worker/inbox`, `worker/mail/inbound.ts`, `worker/connect`, `worker/driveToken.ts`; `server/index.ts` only forwards): health · session · logout · access · sync · inbox, inbox/:id, inbox/taken · mail/in · mail/addresses (GET, POST, DELETE) · mail/unsubscribe · in · in/telegram|discord/:key · out/:key.xml · connect (GET, DELETE) and connect/key, feed, items, hook, test, events, telegram, discord · import/config, import/drive-token, import/file · library (410) · transcribe · fetch · picture · feed · catalogue · catalogue/file · lookup · speech · hermes · ai · ai/settings · ai/usage · free-copy.
- Jobs: sync loop (`src/lib/autoSync.ts`), letters poll (`src/lib/inbox.ts`), feed poll (`src/ui/Following.tsx`, `src/lib/feeds`), slow links (`src/lib/later.ts`), recovery snapshots (`src/lib/recovery.ts`), outgoing events (`src/lib/connect.ts`), reminders (`src/ui/actions/reminders.ts`), picture keeper (`src/lib/pictureKeeper.ts`), service worker install and update (`public/sw.js`); on the server, event delivery after a 202 (`worker/connect`). No scheduled server job found.
- Incoming: phone share target `/` (manifest) · extension hand-over (`extension/bridge.js` → `#/capture`) · bookmarklet (`#/capture`) · file drop anywhere (`src/ui/FileDrop.tsx`) · backup import · files from other readers (`#/bring`) · `/api/mail/in` (via `services/mail-worker` or a mail provider) · `/api/in` (keyed) · `/api/in/telegram|discord/:key` · notification click (`public/sw.js`).
- Other ways in: browser extension popup, page reading and keyboard commands (`extension/manifest.json`); home-screen shortcuts Continue, Add, Practice; Jump (Ctrl/⌘+K); voice commands in the reader (`src/lib/orders.ts`, `src/reader/talk`).

## Meaning and My Words

How it fits together (from source, checked against the graph):

- Selection menu (`src/reader/kit.js`, toolbar): **Meaning**, **Highlight** (H), **Note** (N), **More**. Meaning is shown only when the reader passes `onMeaning`; `src/reader/ReaderScreen.tsx` always does, for both looks (Studio and Pocket). More holds the colours, Look up (`define`), Explain, flashcards and actions, translating, Ask AI, notepad, search, listen and copy.
- Meaning: `kit.js` trims punctuation at the ends, finds the sentence and paragraph and calls `onMeaning` → `ReaderScreen.onMeaning` (one request per place at a time) → `askMeaning` (`src/reader/meaning.ts`) reads the item and settings again: missing item, `aiHold` (`away` for `noAi`, `checking` while sync hasn't read the library), AI off, offline all send nothing → `explainMeaning` (the only caller is `askMeaning`, graph) → `askAi` → `/api/ai` with model `quick`, effort none, no web, 30 s timeout. More than 400 characters is refused before sending. With **My selection** (`share: "passage"`) only the words go, under their section heading or the title; otherwise the words, at most 1,500 characters of sentence and of paragraph, and the title. An empty or incomplete answer counts as a failure.
- Saving: on success a highlight row `{…anchor, color: "yellow", note: "", lookup: {meaning, sentence}}` goes through `putHighlight` (`src/lib/repo.ts`), which queues it for sync and refuses rows deleted for good. A word already saved at that place (another tab) is reused. An item not yet in the library (a followed or letter item) is kept first.
- Reopening: saved words come from `listWords` into `kit.js` `api.words`, are underlined (`::highlight(kit-meaning)`) and open their card from `h.lookup.meaning` with no request. The card says "Written by AI. It can be wrong.", links "Saved to My Words" (`#/notes?view=words`) and offers Remove, which has Undo (toast and the reader's Undo).
- My Words: `src/ui/WordsView.tsx` in `src/ui/Notes.tsx` (`?view=words`) joins `allWords()` with cards of kind `word` (from Look up → Add to my words, the New vocabulary colour and imports from other readers), newest first, with meaning, sentence, own note and book. A row links to `#/read/:doc?h=:id`; the reader jumps there, holds the earlier place ("Back to where you were", × = Stay here). A word whose item is gone shows "Book removed" without a link. Remove here has no Undo; its toast points to Recovery.
- Recovery lists a removed word as "Saved word" (`src/lib/trash.ts`); Restore brings it back; **Delete for good** (`src/ui/Forever.tsx` → `deleteForGood` in `src/lib/forever.ts`) leaves a blank marker, removes its earlier versions and counts words apart from highlights.
- Kept out: `listHighlights`, `allHighlights` and export bundles (`src/lib/export/base.ts`) drop rows with `lookup`. The graph shows `allHighlights` behind the Library, Details, Notes → Highlights, Insights, daily highlights, the map of ideas, Practice from highlights, library search, Ask the library and the outgoing feed; `src/lib/find/shelf.ts` and `src/reader/guide/Connections.tsx` filter `lookup` themselves. The Markdown of highlights and notes (`src/lib/exporter.ts`) keeps words with a "Meaning:" line; full backups and restores keep `lookup` (`normalizeHighlight`).
- Look up: `/api/lookup` sends only the word, language and kind to Wiktionary or Wikipedia through the server, keeps the answer with the item for offline use, and can be switched off in Settings → AI and privacy (`lookUp`).

Promises: README §Meaning and My Words and §Reading and voice; CONTRACTS §Local data and notes (saved word row, kept out, Delete for good, `askMeaning`); DEPLOYMENT §Updating a device, §What gets shared, §lookup; FEATURES Remember row (🟡, "Tried with a stand-in, not with a real AI").

Journeys (all New; role is the Reader unless said):

- M1 · P1 · Selects words in an item → the menu shows Meaning, Highlight, Note, More in that order; More holds the colours, Look up, Explain, flashcards and actions, translate, Ask AI, notepad, search, listen, copy · `#/read/:id` · README
- M2 · P0 · With AI on and set up, selects a word and taps Meaning → "Finding the meaning…", then the meaning with "Written by AI. It can be wrong." and "Saved to My Words"; the word is underlined; one highlight row with `lookup {meaning, sentence}` is stored and survives a reload · README, CONTRACTS
- M3 · P0 · Privacy set to The article or This part, taps Meaning → the AI request holds the words, their sentence, part of the paragraph and the title, never the whole book; model Quick, no web · README
- M4 · P0 · not_allowed · Privacy set to My selection, taps Meaning → the request holds only the words under their heading or title; no sentence, no paragraph · README, CONTRACTS
- M5 · P0 · not_allowed · AI switched off, taps Meaning → no AI request; the card says AI is off with Open Settings and Look up; no word saved · CONTRACTS, FEATURES
- M6 · P0 · not_allowed · Item set to Keep away from AI, taps Meaning → no AI request; "You keep this item away from AI." with Look up; no word saved; Look up sends only the word to the dictionary · README, CONTRACTS
- M7 · P0 · not_allowed · Keep away from AI switched on in another tab while the reader stays open, then Meaning → nothing is sent · CONTRACTS ("read again at the moment of sending")
- M8 · P1 · not_allowed · Offline, taps Meaning → nothing sent; offline message with Try again and Look up; Try again after reconnecting answers and saves · CONTRACTS
- M9 · P1 · not_allowed · With sync on, before the library has been read from the server, taps Meaning on an item that says nothing of the lock → "Checking with your other devices…", nothing sent · CONTRACTS, `src/lib/aiHold.ts` · outside this run (sync)
- M10 · P1 · Server without an AI key, taps Meaning → "not set up" message with Open Settings, nothing saved · `src/reader/meaning.ts` (inferred)
- M11 · P1 · Each new Meaning raises the Quick count in Settings usage by one; at the daily Quick limit → "You’ve reached today’s AI limit. It resets tomorrow.", no word saved · README
- M12 · P1 · wrong input · Selects more than 400 characters and taps Meaning → "That’s a long selection…", nothing sent, no Look up button · `src/reader/meaning.ts`
- M13 · P2 · Selects a word with punctuation around it ("candid,") → the card and the saved word show "candid" · `kit.js` `withoutEdges` (inferred)
- M14 · P1 · The AI fails or stops halfway → message with Try again; no word is saved with half a meaning · `src/reader/meaning.ts` (inferred)
- M15 · P1 · Closes the card before the answer arrives → the word is still saved and underlined, and is in My Words · `kit.js` comment (inferred)
- M16 · P1 · Taps Meaning twice on the same words while waiting → one AI request, one saved word · `ReaderScreen.onMeaning` (inferred)
- M17 · P0 · Taps an underlined saved word after a reload, also with AI off or offline → the saved meaning shows at once; no AI request; Quick usage unchanged · README ("without asking AI again")
- M18 · P1 · Selects the same saved words and taps Meaning → the saved meaning, no new request · `kit.js` (inferred)
- M19 · P2 · Taps a saved word inside a highlighted passage → the word's card opens, not the highlight · `kit.js` `hitTest` (inferred)
- M20 · P2 · Uses Meaning in an item not yet in the library (a followed post or a letter) → the item is kept in the library and the word saved · `ReaderScreen` (inferred)
- M21 · P0 · Opens Notes → My Words (or the card's "Saved to My Words") → every saved word, newest first, with its meaning, sentence and book, and one line saying Meaning's explanations are written by AI · README
- M22 · P1 · Look up → Add to my words → a word card appears in My Words beside the Meaning words; an AI-written card says so · README, CONTRACTS
- M23 · P2 · Opens My Words with no words → "No words yet. Select a word while you read and tap Meaning." · `WordsView.tsx`
- M24 · P2 · Word cards imported from another reader (`#/bring`) or made by the New vocabulary colour appear in My Words; imported ones have no book link · `src/lib/bring/save.ts`, FEATURES (inferred)
- M25 · P0 · Taps a word in My Words → the item opens at that word and flashes it; "Back to where you were" stays until they read past their earlier place; × (Stay here) makes this their place · README
- M26 · P2 · A word whose item is gone shows "Book removed" and is not a link · `WordsView.tsx` (inferred)
- M27 · P0 · Removes a word from its card → underline gone, "Word removed" with Undo; Undo brings back the same word and meaning, in the text and in My Words · `kit.js`
- M28 · P1 · Removes a word in My Words → toast points to Recovery; Recovery lists it as "Saved word"; Restore brings it back with its meaning · `WordsView.tsx`, `src/lib/trash.ts`
- M29 · P0 · Deletes a removed word for good in Recovery → the dialog counts it as a word; afterwards no meaning or sentence is left on the device (no row content, no earlier versions, not in an export), and Undo in a reader still open can't bring it back ("That was deleted for good") · CONTRACTS
- M30 · P1 · Removes a word, then the reader's keyboard Undo and Redo → the word comes back and goes again · `kit.js` (inferred)
- M31 · P0 · not_allowed · With saved words and highlights in an item → words are absent from the reader's Highlights tab and counts, Notes → Highlights, the item's page, library search and Explore, daily highlights on Home, Insights, the map of ideas and Practice from highlights · CONTRACTS, FEATURES
- M32 · P1 · not_allowed · Exports to other apps (Anki, Todoist, Zotero, EPUB, tables, zip) and pictures to share leave words out · CONTRACTS
- M33 · P1 · The Markdown file of highlights and notes includes each word with a "Meaning:" line · CONTRACTS
- M34 · P0 · Export everything (JSON), then restore into an empty library → the word, meaning and sentence come back and are in My Words · README, CONTRACTS · outside this run (backup and restore)
- M35 · P0 · Word saved on one device → appears with its meaning on the other; Remove and Delete for good reach the other device · DEPLOYMENT, CONTRACTS · outside this run (sync)
- M36 · P1 · A device updating from an older version syncs → its words get their meanings back; a "Recovered: …" note may appear · DEPLOYMENT, CONTRACTS · outside this run (sync)
- M37 · P1 · not_allowed · Keep away from AI set on another device, then Meaning here → nothing sent once the lock has synced · CONTRACTS · outside this run (sync)
- M38 · P2 · Deletes for good an item that has saved words → the dialog counts its words, and they leave My Words · `src/lib/forever.ts` `whatGoes` (inferred)
- M39 · P1 · not_allowed · Look-ups switched off in Settings → AI and privacy → Look up sends nothing to `/api/lookup` · DEPLOYMENT

## Sign-in, access and sync

- S1 · P0 · Signed-out visitor on the hosted site sees the password screen; a wrong password is refused, the right one opens the library · DEPLOYMENT
- S2 · P0 · Signs out → the password screen returns, also after a refresh · DEPLOYMENT
- S3 · P0 · not_allowed · Paid and sync endpoints without the key → 401 · DEPLOYMENT
- S4 · P1 · Localhost opens without sign-in · README
- S5 · P0 · Turns on sync; a note on one device and a highlight on another appear on both within about 20 seconds · DEPLOYMENT
- S6 · P1 · Edits made offline are sent on reconnect or next launch · DEPLOYMENT
- S7 · P1 · Both devices change the same item → different fields both kept, losing version in Recovery · DEPLOYMENT
- S8 · P1 · Deletions, restores and Trash reach the other device · DEPLOYMENT
- S9 · P2 · An item too large to sync stays local with a warning · DEPLOYMENT
- S10 · P1 · Password rotated → other sessions end at their first contact · DEPLOYMENT
- S11 · P2 · Localhost forwards sync to the configured HTTPS site · CONTRACTS
- S12 · P1 · not_allowed · Cross-site request to the local API can't call paid features · CONTRACTS

## Adding things

- A1 · P0 · Adds an article by link → it is in the library and opens offline with its pictures · README
- A2 · P1 · A link that can't be saved → Find a free copy is offered · README
- A3 · P1 · Pastes text → a new item · README
- A4 · P0 · Uploads or drops EPUB, PDF, Word, Markdown, text or a saved page, one or many → items with chapters, footnotes and pictures · README
- A5 · P1 · wrong input · A copy-protected book → refused with the possible ways explained · README
- A6 · P1 · Adds something already there → told; Look for doubles goes through the library · README
- A7 · P1 · Saves the open page with the browser extension → the item arrives via Capture · README, `extension/`
- A8 · P1 · Shares a page from the phone's Share menu → saved · manifest share target
- A9 · P2 · Bookmark button saves a page · README
- A10 · P2 · Chooses a file from Dropbox or Google Drive when the server has them · DEPLOYMENT
- A11 · P1 · Brings highlights and words from Kindle, Kobo or Google Play, then undoes the import · FEATURES
- A12 · P2 · Finds a free book or uses their own book server · FEATURES
- A13 · P2 · A slow link carries on later and opens when ready · `src/lib/later.ts` (inferred)
- A14 · P2 · Scans pages or photos and corrects words · `src/ui/ocr` (inferred)

## Library and item pages

- L1 · P0 · Library lists the items; opening one reads it · README
- L2 · P1 · Creates, renames and nests folders, drops items in them · `src/ui/Folders.tsx` (inferred)
- L3 · P1 · Details page shows facts, highlights and notepad; Edit changes title, author, cover, genre, folder, tags and summary · README
- L4 · P0 · not_allowed · Switches on Keep away from AI (Edit, or the Ask AI panel) → nothing of the item is sent by any AI feature · README, CONTRACTS
- L5 · P1 · Moves an item to Trash and restores it · README
- L6 · P2 · Continue (home-screen shortcut) opens the item being read · manifest
- L7 · P2 · New articles are sorted with AI only when that is switched on, or by Suggest these with AI · README

## Reading

- R1 · P0 · Closes and reopens an item, also offline → back at the same place · README
- R2 · P1 · Switches reading aids in Ways to read and saves a mix as a preset · README
- R3 · P1 · Changes typeface, size, spacing, colours or look → highlights stay on their words · CONTRACTS
- R4 · P1 · Uses contents, footnotes, links and bookmarks, then Back to where you were · FEATURES
- R5 · P1 · Short sessions, a good place to stop and the daily goal · FEATURES
- R6 · P2 · Opens the keys list and changes a key or gesture · README
- R7 · P1 · Searches inside an item · FEATURES
- R8 · P1 · Coming back → the story so far · FEATURES
- R9 · P2 · Finishes an item → finish card and marked done · `src/ui/item` (inferred)
- R10 · P1 · Reads right-to-left or another language, translates a passage · FEATURES

## Highlights and notes while reading

- H1 · P0 · Highlights a passage (button or H) → "Highlighted" with Undo; it is there after a reload · README
- H2 · P1 · Highlights the same words in another colour → the colour changes, no second highlight · `kit.js`
- H3 · P0 · Adds a note to a passage, edits it from the highlight card → saved · README
- H4 · P1 · A colour with an effect → flashcard, explanation, action or word card, with Undo · FEATURES
- H5 · P1 · Changes what a colour means in Settings → Appearance → the next highlight follows it · README
- H6 · P1 · Sends a passage to the notepad or a note · `kit.js` (inferred)
- H7 · P1 · Notes → Highlights: filter, tag, delete and Undo, which leaves alone what was deleted for good · code, commit e02a6c0
- H8 · P2 · Daily highlights on Home · CONTRACTS
- H9 · P2 · Makes a picture to share of a quote · CONTRACTS
- H10 · P1 · Undo and redo of highlights in the reader · FEATURES

## Personal notes

- N1 · P0 · New note: first line is the title, changes save themselves and survive a reload · README
- N2 · P1 · An empty draft is not added to the library · CONTRACTS
- N3 · P1 · Headings, bold, lists, checklists, tables and links in the editor · README
- N4 · P1 · Pins, tags and searches notes · README
- N5 · P2 · Imports Markdown and downloads a note as Markdown · README
- N6 · P1 · A stale editor save makes a recovered note instead of overwriting · CONTRACTS
- N7 · P1 · Dictates into a note → text inserted; on failure the audio stays in Recovery · README, CONTRACTS
- N8 · P2 · `[[` in a note offers ideas to link · `src/App.tsx`
- N9 · P1 · Ask this note with AI · README

## AI help

- I1 · P0 · Ask AI about a passage sends only what Settings → AI and privacy allows · README
- I2 · P0 · not_allowed · An item kept away from AI: Ask AI, Explain and recaps send nothing of it, not even its title · CONTRACTS
- I3 · P0 · not_allowed · AI off → no feature sends anything; reading, listening and remembering still work · README
- I4 · P1 · Paperdesk AI on Home with a chosen item, Save as note; the chat is gone after leaving Home · README
- I5 · P1 · Help button: lost focus, confused, bored, tired, forgot, can't picture this · README
- I6 · P1 · Explain, translate and summaries of a part · README
- I7 · P1 · Model menu: preset, model and effort for one chat; web uses its own allowance · README
- I8 · P1 · Daily limits per kind enforced and shown in Settings · README, CONTRACTS
- I9 · P2 · AI settings: budget and credit estimate saved · CONTRACTS
- I10 · P1 · A server failure gives a plain message and keeps what was typed · CONTRACTS (inferred)

## Listening and voice

- V1 · P1 · Listens with a device voice → words marked as spoken; resumes where paused · README
- V2 · P2 · A paid voice speaks only when chosen · DEPLOYMENT
- V3 · P2 · "Two people talk about it" · DEPLOYMENT
- V4 · P2 · Reads along with an audiobook · `src/reader/audiobook` (inferred)
- V5 · P2 · Voice commands in the reader ("meaning" opens Look up) · `src/lib/orders.ts`
- V6 · P1 · Recording limits; with AI off a recording stays on the device · CONTRACTS, Settings

## Practice, learning and insights

- P1 · P0 · Flashcards come due in Practice, are graded and return after 1, 3, 7 and 30 days (a day starts at 4) · README, CONTRACTS
- P2 · P1 · Quick check after a part; what was missed comes back tomorrow · FEATURES
- P3 · P1 · Reading guide: Focus, Plan, Report · README
- P4 · P1 · Insights for 7 or 30 days and one day's page · README
- P5 · P2 · Reading path and daily plan on Home · README
- P6 · P2 · An experiment compared after 7 or 30 days · README
- P7 · P1 · Adaptive repetition changes when cards return · FEATURES

## Actions and habits

- T1 · P1 · An Actionable highlight makes an action that links to its source · FEATURES
- T2 · P1 · Creates, edits and completes actions and habits · `src/ui/actions` (inferred)
- T3 · P2 · A reminder notifies and opens Actions · `src/ui/actions/reminders.ts` (inferred)

## Home and Explore

- E1 · P1 · Explore finds items, text, highlights, notes, cards and actions; clearing the filter restores the list · FEATURES
- E2 · P1 · Jump (Ctrl/⌘+K) opens an item or screen · FEATURES
- E3 · P2 · Home shows today: continue reading, hearts, the plan · README
- E4 · P2 · An old `#/?search=` link opens Explore · `src/ui/router.ts`

## Following, letters and connected apps

- C1 · P1 · Follows a blog or newsletter feed → new posts arrive · `src/ui/Following.tsx` (inferred)
- C2 · P1 · Makes a newsletter address; a letter arrives and is taken in once · `worker/mail`, `services/mail-worker`
- C3 · P2 · Unsubscribes with one click · `worker/mail/inbound.ts`
- C4 · P1 · not_allowed · Makes a key (five at most) and adds an item with it; a withdrawn key is refused · `worker/connect`
- C5 · P2 · A webhook, Discord or Telegram receives events; Try it sends a test · `worker/connect`
- C6 · P2 · Another app reads the outgoing feed · `worker/connect/feed.ts`
- C7 · P1 · On localhost without a server, these say a Paperdesk server is needed · `worker/connect`

## Map of ideas

- X1 · P2 · The map shows ideas and links; one idea's page lists its passages · `src/ui/map` (inferred)
- X2 · P2 · `[[` in a highlight note links an idea · `src/App.tsx`

## Hermes coach

- Q1 · P1 · Ask once: preview, then Ask Hermes · README
- Q2 · P0 · not_allowed · Coaching sends nothing until allowed for the visit or item; revoking stops it · README
- Q3 · P1 · With My selection, coaching is paused and only the menu works · README

## Backup, Recovery and Trash

- B1 · P0 · Export everything (JSON), then import → merged, with a safety snapshot first · README · outside this run (backup)
- B2 · P1 · Back up now in the sidebar updates the last backup time · `src/ui/Shell.tsx`
- B3 · P1 · A very large library exports in parts, each importable · README
- B4 · P0 · Recovery holds earlier note versions and Trash; Restore brings items back · README
- B5 · P0 · Delete for good removes the thing and its copies; it can't come back · CONTRACTS
- B6 · P1 · wrong input · A damaged backup is refused and nothing changes · CONTRACTS
- B7 · P2 · Storage settings: persistent storage, picture copies · README
- B8 · P1 · Voice recordings can be downloaded from Recovery · README

## Settings and setup

- U1 · P1 · Setup questions on first use and again from Settings · `src/ui/router.ts`
- U2 · P2 · A `?section=` link opens its tab at that section · `src/ui/Settings.tsx`
- U3 · P2 · Update available → Reload loads the new version · DEPLOYMENT
- U4 · P2 · The app opens offline · README

## Questions for the product owner

- My Words Remove has no Undo (its toast points to Recovery), while Remove on the meaning card has Undo. Is that intended?
- README says Meaning "follows Settings → Privacy"; the screen calls the tab "AI and privacy". Wording only?
- The voice command "meaning" opens Look up (the dictionary), not Meaning. Intended?
- FEATURES ("Decisions worth knowing") says word meanings are checked against the text like Quick check quotes. Meaning's answer is plain text with no quote to check. Does that line mean Look up's "What it means here"?
- A Meaning that fails or stops halfway may still use a Quick request while saving nothing. Is that acceptable for "each new lookup counts"?
