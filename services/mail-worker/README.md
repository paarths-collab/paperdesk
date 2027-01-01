# Newsletter addresses through Cloudflare

This small Worker hands letters for your Paperdesk addresses to your server. It needs a Cloudflare account (free) and
a domain of its own whose DNS is at Cloudflare (a domain that already receives mail elsewhere can't be used).

1. Make a secret: `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.
2. On the server set `MAIL_PROVIDER=cloudflare`, `MAIL_DOMAIN=your-domain.example` and `MAIL_INBOUND_SECRET=…`.
3. In `wrangler.toml` set `INBOUND_URL` to your server's own address followed by `/api/mail/in`.
4. In this folder: `npx wrangler deploy`, then `npx wrangler secret put MAIL_INBOUND_SECRET` (the same secret).
5. In the Cloudflare dashboard: Email Routing for the domain (it adds the MX, SPF and DKIM records), then a catch-all
   rule with the action "Send to a Worker" → `paperdesk-mail`. Catch-all rules exist only for the domain itself,
   not for a subdomain.

Then make an address in Paperdesk (Settings → Capture → Newsletters by email) and send it a letter. Also try an
address you have switched off, and a letter larger than 10 MB: both should bounce.

Nothing here has been run on Cloudflare by the authors; its code is tested with a stand-in message.
