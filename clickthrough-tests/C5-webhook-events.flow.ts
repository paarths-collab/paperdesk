import { createHmac, randomBytes } from 'node:crypto';
import { flow, rows } from './helpers/harness.ts';
import { hosted, until, wait, LAUNCH } from './helpers/batch-A-hosted.ts';

await flow('C5 send app events to a web address', async (f) => {
  const h = await hosted(f, { READER_SECRETS_KEY: randomBytes(32).toString('base64url') });
  try {
    const { page } = await h.profile('reader');
    await h.signIn(page, { sync: false });
    // Something already in the library before the hook exists, to see that it is not sent.
    const early = await h.addItem(page, 'C5early');
    await h.highlight(page, 'spoke with a laconic grace');
    await until('the early highlight', async () => (await rows(page, 'highlights')).length === 1);
    await wait(1500);

    const openHooks = async () => {
      await page.goto(`${h.origin}/#/settings?section=connect`);
      const part = page.locator('details.con-part').filter({ hasText: 'Messages to another service' });
      await part.locator('summary').first().waitFor();
      if (!(await part.getByLabel('Address to send to').isVisible())) await part.locator('summary').first().click();
      await part.getByLabel('Address to send to').waitFor();
      return part;
    };
    let part = await openHooks();
    await part.getByLabel('Address to send to').fill('https://hooks.example.com/paperdesk');
    await f.see('A new highlight is ticked', true, () => part.getByRole('checkbox', { name: 'A new highlight' }).isChecked());
    await part.getByRole('button', { name: 'Add', exact: true }).click();
    const hook = part.locator('.con-list li').filter({ hasText: 'hooks.example.com' });
    await f.see('the hook is listed with 1 kind', [1, true], async () => [await hook.count(), ((await hook.textContent()) ?? '').includes('1 kind')]);
    const shown = part.getByRole('status').filter({ hasText: 'Signing secret.' });
    await f.see('Signing secret. is shown once', 1, () => shown.count());
    const secret: string = (await shown.locator('code').textContent()).trim();
    const got = () => h.pretend.asked.filter((r) => r.url === '/hooks.example.com/paperdesk').map((r) => ({ ...r, data: JSON.parse(r.body) }));
    await hook.getByRole('button', { name: 'Send a test' }).click();
    await f.see('toast The test arrived', true, () => page.getByText('The test arrived').first().isVisible());
    await f.see('Last results shows answer 200', true, async () => ((await hook.locator('details').textContent()) ?? '').includes('answer 200'));
    await f.see('the double received one test message', 1, async () => got().length, 2000);
    const verifies = (m: any) => {
      const id = m.headers['webhook-id'], at = m.headers['webhook-timestamp'], sig = String(m.headers['webhook-signature'] ?? '');
      const want = 'v1,' + createHmac('sha256', Buffer.from(secret.replace(/^whsec_/, ''), 'base64')).update(`${id}.${at}.${m.body}`).digest('base64');
      return [!!id, !!at, sig.split(' ').includes(want)];
    };
    await f.check('its webhook-id, webhook-timestamp and webhook-signature headers verify against the secret', [true, true, true], async () => verifies(got()[0]), 500);
    f.note('type of the test message', got()[0]?.data.type);

    const late = await h.addItem(page, 'C5late');
    await h.highlight(page, 'Her ebullient laughter');
    await f.see('the highlight is saved', 1, async () => (await rows(page, 'highlights')).filter((x: any) => !x.deleted && x.docId === late.id).length);
    const marks = () => got().filter((m) => m.data.type === 'highlight.created');
    await f.see('the double receives a highlight.created message for the new highlight', true, async () => marks().some((m) => m.body.includes('ebullient laughter')), 75_000);
    await wait(3000);
    await f.check('exactly one highlight.created, none for the highlight that was there before', [1, false], async () => [marks().length, marks().some((m) => m.body.includes('laconic grace'))], 500);
    await f.check('the highlight message verifies too', [true, true, true], async () => verifies(marks()[0]), 500);
    f.note('messages received', got().map((m) => m.data.type));

    h.pretend.state.answer = () => ({ status: 500, body: 'no' });
    part = await openHooks();
    await hook.getByRole('button', { name: 'Send a test' }).click();
    await f.see('toast The other side answered 500', true, () => page.getByText('The other side answered 500').first().isVisible(), 60_000);
    await hook.getByRole('button', { name: 'Delete' }).click();
    await f.see('the hook leaves the list', 0, () => hook.count());
    await page.reload();
    part = await openHooks();
    await wait(1000);
    await f.see('after reload no hook is listed and the secret is not shown', [0, 0, false], async () => [await part.locator('.con-list li').count(), await part.getByText('Signing secret.').count(), (await page.content()).includes(secret)]);
    await h.verdict();
  } finally { await h.close(); }
}, { launch: LAUNCH });
