import { flow, rows, BASE } from './helpers/harness.ts';
import { go } from './helpers/batch-F.ts';
const EML = ['From: The Made-up Weekly <weekly@letters.example>', 'To: reader@somewhere.example', 'Subject: Issue of the purple heron', 'Date: Mon, 28 Dec 2026 08:00:00 +0000', 'MIME-Version: 1.0', 'Content-Type: text/html; charset=utf-8', '', '<html><body><h1>Issue of the purple heron</h1><p>This letter is synthetic. The heron stood very still in the shallow water for most of the morning, and nobody disturbed it.</p><p>A second paragraph so that the letter has something to read.</p></body></html>', ''].join('\r\n');
await flow('C7 what needs a server says so, and the ways that need none are offered', async (f) => {
  const { page } = await f.reader();
  await go(page, '#/settings?section=capture');
  await page.getByText('Connect other apps', { exact: true }).click();
  await f.see("'Sending things in and out needs a Paperdesk server…'", true, () => page.getByText('Sending things in and out needs a Paperdesk server. The ways below that need none still work.').isVisible());
  await f.see("'Recipes' is shown", true, () => page.getByRole('heading', { name: 'Recipes' }).isVisible());
  await f.see('no Make a key, feed, webhook, Telegram or Discord controls', [0, 0, 0, 0, 0], async () => [
    await page.getByRole('button', { name: 'Make a key' }).count(),
    await page.getByText('A feed of your highlights', { exact: true }).count(),
    await page.getByText('Messages to another service', { exact: true }).count(),
    await page.getByText('Telegram', { exact: true }).count(),
    await page.getByText('Discord', { exact: true }).count()]);
  const letters = page.getByRole('region', { name: 'Newsletters by email' });
  await f.see("'Newsletters by email' says it needs a mail service connected to a Paperdesk server", true, async () => (await letters.innerText()).includes('needs a mail service connected to your Paperdesk server'));
  await f.see("it offers 'Add a saved letter' and 'Open Letters', and no 'Make an address'", [1, 1, 0], async () => [
    await letters.getByRole('link', { name: 'Add a saved letter' }).count(), await letters.getByRole('link', { name: 'Open Letters' }).count(), await page.getByRole('button', { name: 'Make an address' }).count()]);
  await letters.getByRole('link', { name: 'Add a saved letter' }).click();
  await page.locator('main input[type=file]').first().setInputFiles({ name: 'heron.eml', mimeType: 'message/rfc822', buffer: Buffer.from(EML) });
  await page.getByRole('button', { name: 'Save to library' }).click();
  await f.see('setup: the letter is saved', 1, async () => (await rows(page, 'docs')).length);
  await go(page, '#/settings?section=capture');
  await page.getByRole('region', { name: 'Newsletters by email' }).getByRole('link', { name: 'Open Letters' }).click();
  await page.getByRole('heading', { name: 'Letters', level: 1 }).waitFor();
  await f.see('Letters lists the uploaded letter', true, async () => (await page.locator('main').innerText()).includes('Issue of the purple heron'));
  f.note('Letters page', (await page.locator('main').innerText()).slice(0, 600));
  await page.reload();
  await f.see('the uploaded letter is the only thing added', [1, 0, 0], async () => [(await rows(page, 'docs')).length, (await rows(page, 'notes')).length, (await rows(page, 'highlights')).length]);
  const kept = await rows(page, 'kept');
  f.note('kept rows', kept.map((k: any) => [k.kind, k.key]));
  await f.see('no key or address was made', [], async () => (await rows(page, 'kept')).filter((k: any) => /address|mail-sender|key|hook/.test(`${k.kind} ${k.key}`)).map((k: any) => k.key));
  const answer = await fetch(`${BASE}/api/in`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer made-up-key' }, body: JSON.stringify({ url: 'https://news.example.com/a', text: 'hello' }) });
  f.note('POST /api/in', { status: answer.status, body: (await answer.text()).slice(0, 200) });
  await f.see('POST /api/in on this server accepts nothing (404)', 404, async () => answer.status);
});
