import { startServer } from './helpers/servers.ts';
// A server of its own with no AI: the harness and helpers read the app's address when they are loaded, so they come after.
const server = await startServer('m10', { OPENAI_API_KEY: '', AI_BASE_URL: '' });
process.env.CT_BASE_URL = server.url;
const { flow } = await import('./helpers/harness.ts');
const { addSample, meaning, savedWords } = await import('./helpers/app.ts');

await flow('M10 Meaning on a server with no AI says so', async (f) => {
  try {
    const { page } = await f.reader();
    await addSample(page, `m10${Date.now()}`);
    f.allow((p) => p.startsWith('POST /api/ai 503') || p.startsWith('console error: Failed to load resource: the server responded with a status of 503'), 'the server has no AI and says not-set-up');
    const card = await meaning(page, 'laconic');
    await f.see('the card says AI is not set up', true, () => card.getByText(/AI isn['’]t set up here yet\. Everything else works\./).isVisible());
    const open = card.getByRole('link', { name: 'Open Settings' });
    await f.see('it offers Open Settings and Look up', [true, true], async () => [await open.isVisible(), await card.getByRole('button', { name: 'Look up' }).isVisible()]);
    await f.see('no saved word', 0, async () => (await savedWords(page)).length);
    await open.click();
    await f.see('Settings opens on AI and privacy', ['page', true], async () => [await page.getByRole('navigation', { name: 'Settings' }).getByRole('link', { name: 'AI and privacy' }).getAttribute('aria-current'), /#\/settings\?section=ai/.test(page.url())]);
    await f.see('still no saved word', 0, async () => (await savedWords(page)).length);
  } finally {
    await server.stop();
  }
});
