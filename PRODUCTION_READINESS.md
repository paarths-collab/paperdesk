# The reading core, December 2026

What was built is listed in [FEATURES.md](./FEATURES.md). This is how it was checked, and what still needs a person.

**Checked for every change:** types, about 2,900 unit tests, sync against a real PostgreSQL, the built local server, the built Railway entry, the Vercel output, two tests in a real browser (`npm run test:browser` and `npm run test:offline`) and `npm audit`.

**Checked by hand and by script in Chromium,** on phone-sized and desktop-sized screens, in light and dark:

- A library made by the version before this work opens with everything in place: items, highlights with their notes, folders, notes, positions, versions and Trash. The first start also makes a safety snapshot.
- Two signed-in devices with one library: changes, conflicts, reading positions, signing out elsewhere, starting without a connection.
- Highlights stay on their words with every typeface, size and layout; the line being read stays where it is when a phone is turned.
- Speed, on a processor made four times slower: the app opens in half a second and an article in one second once it is on the device; a saved text opens in 0.3 to 0.5 seconds, a book of 250,000 words in one second, and scrolls without long pauses; a library of 2,000 items opens in 0.3 seconds.
- Every screen, sheet and window was run through an accessibility checker and a check of button sizes.

**Not checked, because it can’t be from here:** Safari and Firefox, real iPhones and Android phones, real screen readers, real voices, real answers from OpenAI, a live deployment on Railway, Neon and Vercel, and the extension in the browser stores. Please try these before relying on them.

# Automatic sync

Optional account-free sync now uses the hosted Node backend with Neon Postgres. The browser queues offline edits and connects only after opt-in. Read [deployment and first sync](./DEPLOYMENT.md) before enabling it. The local and hosted integration checks run on temporary loopback servers. Two-device tests use isolated IndexedDB instances and a disposable PostgreSQL server. Real Neon, Railway, Vercel, phone and live OpenAI verification remain separate deployment steps.

## Earlier local-only release notes

The following describes the previous release before automatic sync.

# Local-use readiness

The supported setup is now one personal local app with optional OpenAI. No cloud database or deployment is required. Personal notes, reading, highlights, backups, Trash and version recovery use the existing local browser database.

The cloud storage adapters, PostgreSQL package, database initialization command, sync startup and device-pairing UI have been removed. The local server handles OpenAI without pairing, with loopback/origin checks and durable local daily usage counters. Existing browser data is preserved.

Verification counts (app/API tests, build-script tests, builds): as of 5 December 2026: 811 app/API tests passed (6 skipped), 9 build-script tests passed, typecheck clean, `build` and `build:vercel` succeed, `test:integration` and `test:hosted` pass, `npm audit --omit=dev` finds 0 vulnerabilities. The built local HTTP integration is expected to pass without a database or OpenAI key, including origin/Host restrictions, private-file protection and missing-key feedback. Standalone note creation/reopening, durable counters and mocked transcription are covered. The editor bundle still produces a non-blocking size warning.

A real OpenAI/microphone call needs your API key and is not claimed by mocked tests. Export backups regularly: browser storage and its recovery snapshots do not protect against device loss or clearing site data. There is no automatic cross-device sync. For hosted use, use the separate Railway/Vercel setup described below.

## Railway/Vercel deployment preparation — 5 December 2026

A separate Dockerized Railway backend and Vercel static frontend build are prepared. The Railway runtime requires private API access and a persistent volume for usage counters; Vercel proxies API requests and holds no OpenAI key. Local mode remains unchanged. No live resources have been created or deployed: the user is handling deployment. Docker is installed here but its daemon is not running, so a real container build remains unverified. See DEPLOYMENT.md for the required settings and acceptance checks.

Validation for the prepared split deployment: test counts as of 5 December 2026: 811 app/API tests passed (6 skipped), 9 build-script tests passed, typecheck clean, `build` and `build:vercel` succeed, `test:integration` and `test:hosted` pass, `npm audit --omit=dev` finds 0 vulnerabilities. The original local server and the hosted backend HTTP checks (`test:integration`, `test:hosted`) exercise private-key enforcement, Railway volume requirements, counter persistence across process restarts, and missing-OpenAI-key behavior. No live hosting or paid OpenAI call was made.

## Build and ops hardening — 5 December 2026

- The hosted frontend sends a Content-Security-Policy with `script-src 'self'`; the first-paint script is now `public/boot.js`, and the Vercel build fails if the page gains an inline script. Headers live in `scripts/build-vercel.mjs` (Build Output `config.json`), not `vercel.json`.
- Missing `/assets/*` files return 404 instead of the app page; hashed assets are immutable-cached and `sw.js` is `no-cache`.
- The service worker no longer serves a new `index.html` with assets that only a waiting worker has, and never caches HTML as an asset.
- CI runs `npm run check`, both integration checks, the Vercel build and `npm audit --omit=dev --audit-level=high`, once per push to `main` or pull request, with cancel-in-progress.
- Removed the legacy `helper/`, `supabase/`, `scripts/check-db.mjs`, `tsconfig.tsbuildinfo` and the `allowScripts` field.
- Third-party contact points are documented: archive.org and Unpaywall (`/api/free-copy`), and OpenAI (optional). Typefaces come with the app. The server downloads the pictures of saved articles (`/api/picture`) and the app keeps them for reading offline; one that isn't kept loads from its own site.
- Not verified here: a real Docker image build, a live Vercel deployment (route/header behaviour is covered by script tests only), and real OpenAI calls.
