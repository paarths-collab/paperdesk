# Clickthrough notes for Paperdesk

- Build: `npm run build` makes `dist/` and `.server/` (both git-ignored) · package.json · 2026-12-31
- Start: `READER_PORT=<port> node scripts/local-server.mjs` serves app and API on 127.0.0.1; it answers only Host localhost or 127.0.0.1 with that port · scripts/local-server.mjs · 2026-12-31
- Data: the library is in the browser's IndexedDB `reader-local`, so a fresh browser profile is a fresh library; the server writes usage to `.reader-data/` (git-ignored) · source · 2026-12-31
- AI without a key: run `node clickthrough-tests/helpers/stand-in-ai.mjs <port>` and start the server with `AI_BASE_URL=http://127.0.0.1:<port>/v1 AI_FORM=chat AI_MODEL_QUICK=stand-in-quick OPENAI_API_KEY=`; `GET /__requests` shows what Paperdesk sent · observed · 2026-12-31
- Tests: no `@playwright/test`; `clickthrough-tests/helpers/harness.ts` uses the installed Playwright library. Run one with `CT_BASE_URL=… CT_AI_URL=… ATTEMPT=<dir> node clickthrough-tests/<flow>.flow.ts` (Node 22 strips the types) · observed · 2026-12-31
- Controls: the selection menu is `role=toolbar` "Selection actions"; the Meaning card is `role=dialog` "Meaning" · observed · 2026-12-31
- Controls: "Use AI" is a switch with only an aria-label; AI and other shared settings are stored in the `kept` table, not `settings`; after a reload Settings first shows defaults, so wait for the stored value · observed · 2026-12-31
- Controls: the daily limit fields are inside the closed "Models, spending and limits" section · observed · 2026-12-31
- Controls: a card opened by tapping a saved word ignores clicks for 500 ms; open it with Meaning to press Remove · src/reader/kit.js · 2026-12-31
- Item privacy: Keep away from AI is the `#e-away` switch on the item's Edit tab, then "Save changes" · src/ui/Details.tsx · 2026-12-31
- Isolation: `local-server.mjs` always writes to `<its folder>/.reader-data`, so run each parallel server from its own copy of `scripts/ dist/ .server/ package.json` (node_modules resolves from the checkout above it); `clickthrough-tests/helpers/servers.ts` (`startServer`, `copyBuild`) does this for servers a test starts itself · scripts/local-env.mjs · 2027-01-01
- Environment: start servers with only the settings named (`env -i PATH HOME …`); a `.env` in the checkout would otherwise reach them through vite's loadEnv · scripts/local-env.mjs · 2027-01-01
- Load: 4 cores here; three browsers at a time kept timings steady across 371 runs · observed · 2027-01-01
- Hosted mode: `scripts/backend-server.mjs` serves only /api; tests put their own HTTPS front on `reader.test` before it (helpers/batch-A-hosted.ts), with Chromium args `--host-resolver-rules=MAP reader.test 127.0.0.1` and `--ignore-certificate-errors`, proxy variables removed; the app skips sign-in on localhost names · observed · 2027-01-01
- Database: Postgres 16 is installed; `initdb` refuses root, so run it as the `postgres` user (`runuser -u postgres --`) in a folder that user owns, on 127.0.0.1 only; make one database per test · observed · 2027-01-01
- Messages: after a message with a button (Undo), ordinary messages are dropped for 4.5 s (src/ui/toast.tsx), so a test that checks a confirmation right after one with Undo sees nothing · src/ui/toast.tsx · 2027-01-01
- Outside services: OpenAI endpoints go to a stand-in through a `NODE_OPTIONS=--import` preload (helpers/batch-E-openai-preload.mjs); Hermes through helpers/batch-E-hermes.mjs; article sites through helpers/batch-B-site.mjs · clickthrough-tests · 2027-01-01
- Hosted tests read the throwaway database's admin address from `<run folder>/private/pg-admin.url` (three folders above the attempt folder, mode 600, never printed); the lead writes it after starting Postgres · clickthrough-tests/helpers/batch-A-hosted.ts · 2027-01-01
