import { flow, rows } from './helpers/harness.ts';
import { hosted, wait, LAUNCH } from './helpers/batch-A-hosted.ts';
import { letter, post, makeAddress, openLetters, waitingOnServer, mailSettings, MAIL_DOMAIN } from './helpers/batch-A-mail.ts';

await flow('C2 a newsletter arrives by email and is let in', async (f) => {
  const { secret } = mailSettings();
  const h = await hosted(f, { MAIL_DOMAIN, MAIL_INBOUND_SECRET: secret });
  try {
    const { page } = await h.profile('reader');
    await h.signIn(page, { sync: false });
    const address = await makeAddress(h, page, 'Synthetic Weekly');
    f.note('address', address);
    await f.see('an address ending in the test mail domain', true, async () => address.endsWith('@' + MAIL_DOMAIN));
    await f.see('with a switch and a Copy control', [true, true], async () => [await page.getByRole('button', { name: 'Receive at Synthetic Weekly' }).isVisible(), await page.locator('#letters').getByRole('button', { name: 'Copy the address' }).isVisible()]);

    const subject = 'Synthetic garden letter 4471', words = 'The marigold count this week was forty seven, written only in this letter.';
    const body = letter(address, subject, words);
    const docs = async () => (await rows(page, 'docs')).filter((d: any) => !d.deleted && d.title === subject).length;
    await f.see('a post with a wrong signature is answered 401', 401, async () => (await post(h, 'f'.repeat(64), address, body)).status);
    await openLetters(h, page);
    await f.see('and nothing arrives', [0, 0, 0], async () => [await waitingOnServer(h), await page.getByText(subject).count(), await docs()]);

    await page.goto(`${h.origin}/#/settings?section=letters`);
    await f.see('the signed letter is taken', 200, async () => (await post(h, secret, address, body)).status);
    await openLetters(h, page);
    const card = page.locator('.letter-waiting li').filter({ hasText: subject });
    await f.see('it waits under New senders with Let in and Block', [true, true, true, true], async () => [
      await page.getByRole('heading', { name: 'New senders' }).isVisible(), await card.isVisible(),
      await card.getByRole('button', { name: 'Let in' }).isVisible(), await card.getByRole('button', { name: 'Block' }).isVisible()], 30_000);
    await f.see('it is not in the library yet', 0, docs, 2000);
    await page.goto(`${h.origin}/#/library`);
    await page.locator('main').waitFor();
    await wait(1000);
    await f.see('the Library does not list it', 0, () => page.getByRole('link', { name: subject }).count());

    await openLetters(h, page);
    await card.getByRole('button', { name: 'Let in' }).click();
    const listed = page.locator('ul[aria-label="New letters"] li').filter({ hasText: subject });
    await f.see('after Let in it is listed under Letters', 1, () => listed.count());
    await listed.getByRole('link').click();
    await f.see('and opens in the reader with its text', true, () => page.locator('article').getByText(words).isVisible());

    await f.see('posting the identical letter again is accepted', 200, async () => (await post(h, secret, address, body)).status);
    await openLetters(h, page);
    await wait(2000);
    await f.see('still exactly one copy', [1, 0], async () => [await docs(), await page.locator('.letter-waiting li').count()]);
    await f.see('Letters lists it once', 1, () => page.locator('.letter-list li').filter({ hasText: subject }).count());
    await page.reload();
    await f.see('one item from the letter after reload', 1, docs);
    await f.see('the server letter box holds no waiting letter', 0, () => waitingOnServer(h));
    f.allow((p) => /status of 401/.test(p), 'the wrong-signature post is made outside the browser');
    await h.verdict();
  } finally { await h.close(); }
}, { launch: LAUNCH });
