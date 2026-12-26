// Cloudflare Email Worker for Paperdesk's newsletter addresses. It reads the envelope, signs the letter as it came
// and posts it to your Paperdesk server. An address the server doesn't know is refused during delivery, so nothing is
// kept and the sender learns it. It reads nothing of the letter itself and logs nothing.
const MAX = 10 * 1000 * 1000; // Workers Free has 10 ms of CPU a letter: lower this to 5 MB there.
const enc = new TextEncoder();
const hex = (bytes) => [...new Uint8Array(bytes)].map((x) => x.toString(16).padStart(2, "0")).join("");
const base64url = (text) => btoa(String.fromCharCode(...enc.encode(text))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

const worker = {
  async email(message, env) {
    if (message.rawSize > MAX) return message.setReject("Message too large");
    const body = await new Response(message.raw).arrayBuffer();
    const envelope = base64url(JSON.stringify({ to: message.to, from: message.from }));
    const time = String(Math.floor(Date.now() / 1000));
    const digest = hex(await crypto.subtle.digest("SHA-256", body));
    const key = await crypto.subtle.importKey("raw", enc.encode(env.MAIL_INBOUND_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signature = hex(await crypto.subtle.sign("HMAC", key, enc.encode(`v1.${time}.${envelope}.${digest}`)));
    const response = await fetch(env.INBOUND_URL, {
      method: "POST", redirect: "manual", body,
      headers: { "content-type": "message/rfc822", "x-inbound-timestamp": time, "x-inbound-envelope": envelope, "x-inbound-signature": `v1=${signature}` },
    });
    if (response.status === 404) return message.setReject("No such address");
    if (response.status === 413) return message.setReject("Message too large");
    // Anything else that isn't fine is passing trouble: the sending server tries again.
    if (!response.ok) throw new Error(`Paperdesk answered ${response.status}`);
  },
};
export default worker;
