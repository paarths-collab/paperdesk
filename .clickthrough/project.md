# Clickthrough notes for Paperdesk

- Build: `npm run build` makes `dist/` and `.server/` (both git-ignored) · package.json · 2026-12-31
- Start: `READER_PORT=<port> node scripts/local-server.mjs` serves app and API on 127.0.0.1; it answers only Host localhost or 127.0.0.1 with that port · scripts/local-server.mjs · 2026-12-31
- Data: the library is in the browser's IndexedDB `reader-local`, so a fresh browser profile is a fresh library; the server writes usage to `.reader-data/` (git-ignored) · source · 2026-12-31
- AI without a key: run `node clickthrough-tests/helpers/stand-in-ai.mjs <port>` and start the server with `AI_BASE_URL=http://127.0.0.1:<port>/v1 AI_FORM=chat AI_MODEL_QUICK=stand-in-quick OPENAI_API_KEY=`; `GET /__requests` shows what Paperdesk sent · observed · 2026-12-31
- Tests: no `@playwright/test`; `clickthrough-tests/helpers/harness.ts` uses the installed Playwright library. Run one with `CT_BASE_URL=… CT_AI_URL=… ATTEMPT=<dir> node clickthrough-tests/<flow>.flow.ts` (Node 22 strips the types) · observed · 2026-12-31
- Controls: the selection menu is `role=toolbar` "Selection actions"; the Meaning card is `role=dialog` "Meaning" · observed · 2026-12-31
- Controls: "Use AI" is a switch with only an aria-label; AI settings are stored outside the `settings` table, so read them back from a reloaded Settings page · observed · 2026-12-31
- Controls: the daily limit fields are inside the closed "Models, spending and limits" section · observed · 2026-12-31
- Controls: a card opened by tapping a saved word ignores clicks for 500 ms; open it with Meaning to press Remove · src/reader/kit.js · 2026-12-31
- Item privacy: Keep away from AI is the `#e-away` switch on the item's Edit tab, then "Save changes" · src/ui/Details.tsx · 2026-12-31
