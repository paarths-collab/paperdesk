import { randomBytes } from 'node:crypto';
import { flow } from './helpers/harness.ts';
import { hosted, newKey, LAUNCH } from './helpers/batch-A-hosted.ts';

await flow('S1 hosted site: password screen, wrong password refused, right one opens the library', async (f) => {
  const h = await hosted(f);
  try {
    const { page } = await h.profile('visitor');
    const login = page.locator('main.login');
    await page.goto(h.origin + '/');
    await h.passwordBox(page).waitFor();
    await f.see('sign-in screen: title, line, Password field and Sign in', [true, true, true, true], async () => [
      await login.getByRole('heading', { name: 'Paperdesk' }).isVisible(), await login.getByText('Sign in to your private library.').isVisible(),
      await h.passwordBox(page).isVisible(), await page.getByRole('button', { name: 'Sign in', exact: true }).isVisible()]);
    await f.see('no library is shown', [0, 0], async () => [await page.getByRole('link', { name: 'Library' }).count(), await page.getByRole('link', { name: 'Settings' }).count()]);
    await f.see('before the right password GET /api/session answered 401', true, async () => h.problems.some((p) => p.what === 'GET /api/session 401'));
    let wrong = ''; while (wrong.length < 43) wrong += randomBytes(48).toString('base64').replace(/[^A-Za-z0-9]/g, '');
    await h.submit(page, wrong.slice(0, 43), { sync: true });
    await f.see('wrong password is refused', true, () => page.getByRole('alert').filter({ hasText: 'Incorrect Paperdesk password.' }).isVisible());
    await f.see('still on the sign-in screen', 1, () => login.count());
    await f.see('the wrong password was refused by the server', true, async () => h.problems.some((p) => p.what === 'POST /api/session 401'));
    await h.submit(page, h.password, { sync: true });
    await h.opened(page);
    await f.see('the library opens', true, () => page.getByRole('link', { name: 'Settings' }).first().isVisible());
    await page.reload();
    await f.see('after a reload the library is still open', [0, true], async () => [await login.count(), await page.getByRole('link', { name: 'Settings' }).first().isVisible()]);
    await h.verdict((p) => p.what === 'POST /api/session 401' && !p.signedIn);
  } finally { await h.close(); }
}, { launch: LAUNCH });
