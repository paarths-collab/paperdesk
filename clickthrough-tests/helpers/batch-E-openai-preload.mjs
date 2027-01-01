// Loaded into a test's own Paperdesk server (NODE_OPTIONS=--import): calls to api.openai.com go to the stand-in at
// CT_OPENAI_STANDIN, and nothing else may leave this machine.
import net from 'node:net';

const standIn = process.env.CT_OPENAI_STANDIN;
if (!standIn?.startsWith('http://127.0.0.1:')) throw new Error('CT_OPENAI_STANDIN has to be a 127.0.0.1 address');
const local = (host) => !host || host === '127.0.0.1' || host === 'localhost' || host === '::1';

const real = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === 'api.openai.com') {
    console.log(`redirected to stand-in: ${url.pathname}`);
    return real(standIn + url.pathname + url.search, init);
  }
  if (!local(url.hostname)) { console.log(`refused outside address: ${url.hostname}`); return Promise.reject(new TypeError('outside address refused by the test preload')); }
  return real(input, init);
};

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof first === 'object' && first ? first.host : typeof args[1] === 'string' ? args[1] : undefined;
  if (!local(host)) { console.log(`refused outside connection: ${host}`); throw new Error('outside connection refused by the test preload'); }
  return connect.apply(this, args);
};
