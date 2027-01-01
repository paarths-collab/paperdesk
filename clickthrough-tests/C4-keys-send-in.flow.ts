import { flow, rows } from './helpers/harness.ts';
import { hosted, wait, LAUNCH } from './helpers/batch-A-hosted.ts';

await flow('C4 send something in with a personal key, and withdraw it', async (f) => {
  const h = await hosted(f);
  try {
    const { page } = await h.profile('reader');
    await h.signIn(page, { sync: false });
    const openKeys = async () => {
      await page.goto(`${h.origin}/#/settings?section=connect`);
      await page.reload();
      const part = page.locator('details.con-part').filter({ hasText: 'Send things to Paperdesk' });
      if (!(await part.getByLabel('Name for the new key').isVisible()) && !(await part.locator('.con-list').isVisible())) await part.locator('summary').click();
      await part.getByRole('button', { name: 'Copy the address' }).waitFor();
      return part;
    };
    let part = await openKeys();
    const make = async (name: string) => {
      await part.getByLabel('Name for the new key').fill(name);
      await part.getByRole('button', { name: 'Make a key' }).click();
      await part.locator('.con-list li').filter({ hasText: name }).waitFor();
    };
    await make('Key one');
    const shown = part.getByRole('status').filter({ hasText: 'Your new key.' });
    const key: string = (await shown.locator('code').textContent()).trim();
    await f.see('Your new key. is shown once, with the address ending /api/in', [1, true], async () => [await shown.count(), (await part.locator('code').first().textContent()).trim() === `${h.origin}/api/in`]);
    await f.see('the key is listed as Not used yet', true, () => part.locator('.con-list li').filter({ hasText: 'Key one' }).getByText('Not used yet').isVisible());

    const title = 'Synthetic sent item 6630';
    const send = (k: string, t: string) => h.api('POST', '/api/in', { authorization: `Bearer ${k}`, 'content-type': 'application/json' }, JSON.stringify({ title: t, text: `${t}. A short synthetic text sent with a personal key.`, tags: ['synthetic'] }));
    const live = async () => (await rows(page, 'docs')).filter((d: any) => !d.deleted).map((d: any) => d.title);
    const library = async () => {
      await page.goto(`${h.origin}/#/library`);
      const looked = page.waitForResponse((r: any) => new URL(r.url()).pathname === '/api/inbox', { timeout: 20_000 }).catch(() => null);
      await page.reload();
      f.note('the reloaded app looked into the letter box', !!(await looked));
      await wait(1500);
    };
    const onPage = (t: string) => page.getByRole('button', { name: `More actions for “${t}”` }).count();
    await f.see('the POST is answered 202', 202, async () => (await send(key, title)).status);
    await library();
    await f.see('the item appears once in Library with that title', [1, [title]], async () => [await onPage(title), await live()], 30_000);
    await f.see('the same body again is answered 202', 202, async () => (await send(key, title)).status);
    await library();
    await f.see('still one item', [1, [title]], async () => [await onPage(title), await live()]);
    await f.see('a POST with a made-up key is answered 401', 401, async () => (await send('pd_' + 'x'.repeat(40), 'Made-up key item 1188')).status);

    part = await openKeys();
    await f.see('the key text is not shown after leaving', false, async () => (await page.content()).includes(key));
    for (const name of ['Key two', 'Key three', 'Key four', 'Key five']) await make(name);
    await f.see('five keys are listed and the Make a key form is gone', [5, 0, 0], async () => [await part.locator('.con-list li').count(), await part.getByRole('button', { name: 'Make a key' }).count(), await part.getByLabel('Name for the new key').count()]);
    page.once('dialog', (d: any) => void d.accept());
    await part.locator('.con-list li').filter({ hasText: 'Key one' }).getByRole('button', { name: 'Withdraw' }).click();
    await f.see('the withdrawn key leaves the list', [4, 0], async () => [await part.locator('.con-list li').count(), await part.locator('.con-list li').filter({ hasText: 'Key one' }).count()]);
    const after = 'Item sent after withdrawal 2904';
    const refused = await send(key, after);
    await f.see('the POST with it is answered 401 That key isn’t known', [401, true], async () => [refused.status, refused.body.includes('That key isn\'t known') || refused.body.includes('That key isn’t known')]);
    f.note('the refusal', refused.body);
    await library();
    await f.see('no item arrives; the library holds only the one sent item', [title], live);
    part = await openKeys();
    await f.see('after reload four keys are listed', 4, () => part.locator('.con-list li').count());
    await f.see('the key text is not shown again', [0, false], async () => [await part.getByText('Your new key.').count(), (await page.content()).includes(key)]);
    await h.verdict();
  } finally { await h.close(); }
}, { launch: LAUNCH });
