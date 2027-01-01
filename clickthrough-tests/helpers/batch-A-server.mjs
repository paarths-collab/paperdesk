// Starts one of the copy's server scripts (CT_SCRIPT), then keeps it on this machine: its outgoing requests reach only
// loopback (the AI stand-in) and, when PRETEND_SITES is set, pretend *.example.com sites. The way scripts/offline-e2e.mjs does it.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

await import(pathToFileURL(join(process.cwd(), process.env.CT_SCRIPT)).href);
const real = globalThis.fetch;
globalThis.fetch = (address, init = {}) => {
  const url = new URL(address?.url ?? address);
  if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return real(address, init);
  if (process.env.PRETEND_SITES && url.hostname.endsWith('.example.com')) {
    const { dispatcher: _own, ...rest } = init;
    return real(`${process.env.PRETEND_SITES}/${url.hostname}${url.pathname}${url.search}`, rest);
  }
  throw new TypeError('This check reaches no other sites.');
};
