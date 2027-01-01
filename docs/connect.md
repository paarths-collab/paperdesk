# Connect other apps

Everything here is off until you switch it on in **Settings → Capture → Other apps → Connect other apps**. Sending in
and out needs a hosted Paperdesk server (see `DEPLOYMENT.md`). In the recipes, `https://YOUR-PAPERDESK` is the address
you open Paperdesk at.

| Recipe | Needs |
|---|---|
| Apple Shortcuts | Nothing to pay |
| curl or your own tools | Nothing to pay |
| n8n | Free when you run it yourself; their cloud is paid |
| Zapier with the feed | A free account |
| Zapier with webhooks | A paid plan |
| Telegram | A free account and a bot of your own |
| Discord | A free account and an application of your own |
| Notion | Through Zapier or n8n |

None of these could be tried against the real services while this was built. The requests and signatures are tested
against the published formats.

## Send something in

`POST https://YOUR-PAPERDESK/api/in` with your key as `Authorization: Bearer pd_…` (or a `key` field, for tools that
can't set headers). Send JSON, a form or plain text:

```json
{ "url": "https://example.com/article", "tags": ["work"], "folder": "Later", "read": "listen" }
{ "title": "A title", "text": "Some words" }
{ "quote": "Words from a page", "note": "Why I kept them", "url": "https://example.com/article" }
```

`html` and `markdown` work too. At most 1 MB, 60 an hour for each key. The answer is `202` with an id. The same
content, or the same `Idempotency-Key`, within a day counts once. Paperdesk takes it in when it is opened or comes to
the front.

```sh
curl https://YOUR-PAPERDESK/api/in -H "Authorization: Bearer YOUR_KEY" -d "url=https://example.com/article"
```

### Apple Shortcuts: "Save to Paperdesk"

1. In Paperdesk, make a key named Shortcuts and copy it.
2. In Shortcuts, press **+**, name it **Save to Paperdesk**, press **ⓘ** and turn on **Show in Share Sheet**.
3. Add **Get Contents of URL**. Address: `https://YOUR-PAPERDESK/api/in`.
4. Open its options: Method **POST**; header `Authorization` = `Bearer YOUR_KEY`; Request Body **JSON** with a field
   `url` = **Shortcut Input**.
5. From Safari or another app: Share → Save to Paperdesk.

## A feed of your highlights

Choose all highlights, one meaning or one tag, and make the feed. The address ends in `.xml` and is the only secret:
anyone who has it can read the feed. **New address** kills the old one at once. It holds the newest 100, sent by the
device you made it on, while Paperdesk is open there.

- Feed reader: subscribe to the address.
- Zapier, free plan: **RSS by Zapier → New Item in Feed**, then any action.
- n8n: **RSS Feed Trigger** with the address.

## Messages to another service

Pick an https address and what to send: `highlight.created`, `item.saved`, `item.finished`, `task.created`,
`task.done`, `day.review`. The body is `{"type", "timestamp", "data"}`, signed by the
[Standard Webhooks](https://www.standardwebhooks.com/) rules (`webhook-id`, `webhook-timestamp`,
`webhook-signature`) with the secret shown once. Three tries (after 5 s and 30 s), 10 s each, no redirects, public
addresses on the usual https port only. The log keeps the last 20 results: time and status, never contents.

- n8n: a **Webhook** node (POST), use its production address.
- Zapier, paid: **Webhooks by Zapier → Catch Hook**.
- Notion: after either, add a Notion step that creates a page from `data.text` and `data.title`.

Messages are about what happens on the device where you added the address. The server needs `READER_SECRETS_KEY`
(32 or more random characters), which locks the address and the secret.

## Telegram

1. In Telegram, ask **@BotFather** for `/newbot` and copy the token.
2. Paste it in Paperdesk, Telegram, and press Connect. (The server needs `READER_SECRETS_KEY`.)
3. Send your bot the six-digit code. Only that chat is listened to.

A link saves the page, a forwarded text the words, an EPUB, PDF or Word file (up to 10 MB) the file. The bot answers
"Saved" or why not. **Disconnect** removes the webhook and forgets the token. To send one highlight by hand instead,
use `https://t.me/share/url?url=…&text=…` or your device's share sheet.

## Discord

1. At <https://discord.com/developers/applications>, make an application.
2. Give Paperdesk its application id, public key and bot token (used once, to add the commands, and not kept).
3. Paste the address Paperdesk shows into **Interactions Endpoint URL** and save.
4. Install the application to your account (Installation → User install), then run `/save` with the six-digit code.

Then `/save` a link or words, or right-click a message → **Apps → Save to Paperdesk**. Only you see the answers.
To get highlights into a channel, make a channel webhook (Channel settings → Integrations) and add it under
**Messages to another service**.

## Without any server

- `https://YOUR-PAPERDESK/#/add?url=…` puts a page in front of you to save.
- `https://YOUR-PAPERDESK/#/capture?from=share&title=…&text=…` does the same with words.
- A "Read in Paperdesk" button for your own site is in Settings, ready to copy.
- On a computer, an item's page has **Open on my phone**, a code your phone's camera reads.
