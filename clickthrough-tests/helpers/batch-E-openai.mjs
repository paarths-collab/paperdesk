// A local stand-in for api.openai.com, for I7 and V2: POST /v1/responses in the streaming form, and
// POST /v1/audio/speech answering with a short tone. Every call is kept. The preload sends the server's calls here.
import { createServer } from 'node:http';
import { wav } from './batch-E-wav.mjs';

export async function startOpenAI() {
  const calls = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
    req.on('end', () => {
      let json = null; try { json = JSON.parse(body); } catch {}
      calls.push({ at: Date.now(), path: req.url, body: json });
      if (req.method === 'POST' && req.url === '/v1/responses') {
        const text = `STAND-IN OPENAI ANSWER ${calls.filter((c) => c.path === '/v1/responses').length}`;
        const response = { id: 'resp_standin', object: 'response', status: 'completed', model: json?.model, output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text, annotations: [] }] }], usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } };
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta: text })}\n\ndata: ${JSON.stringify({ type: 'response.completed', response })}\n\n`);
        return;
      }
      if (req.method === 'POST' && req.url === '/v1/audio/speech') {
        res.writeHead(200, { 'content-type': 'audio/mpeg' }); res.end(wav([[1.2, 0.4]])); return;
      }
      res.writeHead(404); res.end();
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    calls,
    stop: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
  };
}
