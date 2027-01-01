import { flow, rows } from './helpers/harness.ts';
import { hosted, wait, LAUNCH } from './helpers/batch-A-hosted.ts';
import { letter, post, makeAddress, openLetters, mailSettings, MAIL_DOMAIN } from './helpers/batch-A-mail.ts';

await flow('C3 one-click unsubscribe from a sender', async (f) => {
  const { secret } = mailSettings();
  const h = await hosted(f, { MAIL_DOMAIN, MAIL_INBOUND_SECRET: secret });
  try {
    const { page } = await h.profile('reader');
    await h.signIn(page, { sync: false });
    const address = await makeAddress(h, page, 'Synthetic Weekly');
    const subject = 'Synthetic letter with unsubscribe 5518';
    const body = letter(address, subject, 'This synthetic letter says how to stop it.', ['List-Unsubscribe: <https://news.example.com/unsubscribe>', 'List-Unsubscribe-Post: List-Unsubscribe=One-Click']);
    await f.see('start: the signed letter is taken', 200, async () => (await post(h, secret, address, body)).status);
    await openLetters(h, page);
    await page.locator('.letter-waiting li').filter({ hasText: subject }).getByRole('button', { name: 'Let in' }).click();
    const listed = page.locator('.letter-list li').filter({ hasText: subject });
    await f.see('start: the sender is let in and the letter is listed', 1, () => listed.count(), 30_000);
    const asked = () => h.pretend.asked.filter((r) => r.url.startsWith('/news.example.com/unsubscribe'));
    await f.see('control: nothing was asked of the sender before pressing', 0, async () => asked().length, 500);
    await openLetters(h, page);
    await page.getByText('Senders (1)', { exact: true }).click();
    const sender = page.locator('.letter-senders > li').first();
    await sender.locator('summary').click();
    const button = sender.getByRole('button', { name: 'Unsubscribe at the sender' });
    let question = '';
    page.once('dialog', (d: any) => { question = d.message(); void d.dismiss(); });
    await button.click();
    await wait(3000);
    f.note('the confirmation', question);
    await f.see('cancelling the confirmation sends nothing', 0, async () => asked().length, 500);
    page.once('dialog', (d: any) => void d.accept());
    await button.click();
    await f.see('toast They were asked to stop', true, () => page.getByText('They were asked to stop').first().isVisible());
    await f.see('the button reads Asked to stop and is disabled', true, () => sender.getByRole('button', { name: 'Asked to stop' }).isDisabled());
    await wait(3000);
    await f.see('the sender got exactly one POST with List-Unsubscribe=One-Click', [['POST', 'List-Unsubscribe=One-Click']], async () => asked().map((r) => [r.method, r.body]), 500);
    await page.reload();
    await openLetters(h, page);
    await f.see('the letter stays in the library', 1, async () => (await rows(page, 'docs')).filter((d: any) => !d.deleted && d.title === subject).length);
    await f.see('and is still listed in Letters', 1, () => page.locator('.letter-list li').filter({ hasText: subject }).count());
    await h.verdict();
  } finally { await h.close(); }
}, { launch: LAUNCH });
