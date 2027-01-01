// A stand-in for the AI service, for Clickthrough checks only. Paperdesk's own server talks to it as it would to
// any OpenAI-style service (AI_BASE_URL, AI_FORM=chat), so the app and server are real and only the model's words are fixed.
// It keeps every request it receives in memory, so a test can see exactly what Paperdesk sent.
// Usage: node stand-in-ai.mjs <port>. Listens on 127.0.0.1 only.
import { createServer } from 'node:http';

const port = Number(process.argv[2]);
if (!Number.isInteger(port) || port < 1024) { console.error('Give a port number'); process.exit(1); }
const MEANING = 'STAND-IN MEANING: a plain explanation written by the stand-in.';
let requests = [];
let delay = 0;
let queue = [];
let failWith = 0;

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
  req.on('end', async () => {
    if (req.method === 'GET' && url.pathname === '/__requests') {
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(requests)); return;
    }
    if (req.method === 'POST' && url.pathname === '/__reset') { requests = []; delay = 0; queue = []; failWith = 0; res.writeHead(204); res.end(); return; }
    // Answers for the next requests, in order (a JSON array of strings); after them the default answer again.
    if (req.method === 'POST' && url.pathname === '/__answers') { try { queue = JSON.parse(body).map(String); res.writeHead(204); } catch { res.writeHead(400); } res.end(); return; }
    // Refuse the next requests with this HTTP status (0 stops refusing), for error journeys.
    if (req.method === 'POST' && url.pathname === '/__fail') { failWith = Number(url.searchParams.get('status')) || 0; res.writeHead(204); res.end(); return; }
    // A slow answer, for a test that closes the card while it waits.
    if (req.method === 'POST' && url.pathname === '/__delay') { delay = Math.min(20000, Number(url.searchParams.get('ms')) || 0); res.writeHead(204); res.end(); return; }
    if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
      let json = null; try { json = JSON.parse(body); } catch {}
      const messages = Array.isArray(json?.messages) ? json.messages : [];
      requests.push({ at: Date.now(), model: json?.model, text: messages.map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))).join('\n---\n') });
      if (delay) await new Promise((done) => setTimeout(done, delay));
      if (failWith) { res.writeHead(failWith, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'stand-in refused', type: 'server_error' } })); return; }
      const content = queue.length ? queue.shift() : MEANING;
      const answer = { id: 'stand-in', object: 'chat.completion', model: json?.model ?? 'stand-in', choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] };
      if (json?.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content } }] })}\n\ndata: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
      } else { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(answer)); }
      return;
    }
    // A transcription service in OpenAI's form, for voice dictation (AI_VOICE_URL pointing here).
    if (req.method === 'POST' && url.pathname === '/v1/audio/transcriptions') {
      requests.push({ at: Date.now(), model: 'transcription', text: `[audio upload of ${body.length} characters]` });
      if (failWith) { res.writeHead(failWith, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'stand-in refused' } })); return; }
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ text: queue.length ? queue.shift() : 'STAND-IN TRANSCRIPT of the recording.' })); return;
    }
    res.writeHead(404); res.end();
  });
});
server.listen(port, '127.0.0.1', () => console.log(`stand-in AI on 127.0.0.1:${port}`));
process.on('SIGTERM', () => { server.close(); process.exit(0); });
