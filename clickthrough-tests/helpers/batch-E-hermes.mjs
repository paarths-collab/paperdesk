// A stand-in Hermes gateway for the Q1-Q3 flows: GET /v1/toolsets (every toolset off) and POST /v1/chat/completions.
// It keeps each chat request, and answers with a flashcard or coaching brief whose quote comes from the passage sent.
import { createServer } from 'node:http';

export async function startHermes() {
  const requests = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      const send = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
      if (req.method === 'GET' && req.url === '/v1/toolsets') return send(200, { platform: 'api_server', object: 'list', data: [{ name: 'web', enabled: false }, { name: 'terminal', enabled: false }] });
      if (req.method === 'POST' && req.url === '/v1/chat/completions') {
        const messages = JSON.parse(body).messages;
        const input = JSON.parse(messages[1].content);
        const coach = messages[0].content.includes('exactly these six fields');
        requests.push({ at: Date.now(), coach, input });
        const quote = (input.passage.match(/[^.?!\n]{10,200}[.?!]/)?.[0] ?? input.passage.slice(0, 100)).trim();
        const content = coach
          ? { quote, insight: 'STAND-IN INSIGHT about this paragraph.', challenge: 'STAND-IN CHALLENGE: when would this not hold?', exercise: 'STAND-IN EXERCISE: retell it in one line, then compare.', card: null, action: null }
          : { quote, kind: 'card', title: 'STAND-IN QUESTION about the passage?', answer: 'STAND-IN ANSWER from the passage.', why: 'STAND-IN WHY this helps.' };
        return send(200, { choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(content) } }] });
      }
      send(404, {});
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    base: `http://127.0.0.1:${server.address().port}/v1`,
    requests,
    stop: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
  };
}
