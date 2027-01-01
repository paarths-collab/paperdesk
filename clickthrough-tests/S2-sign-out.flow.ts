import { flow } from './helpers/harness.ts';
import { hosted, LAUNCH } from './helpers/batch-A-hosted.ts';

await flow('S2 hosted site: Sign out ends the session', async (f) => {
  const h = await hosted(f);
  try {
    const { context, page } = await h.profile('reader');
    const login = page.locator('main.login');
    await h.signIn(page, { remember: true, sync: true });
    const cookies = await context.cookies();
    const session = cookies.find((c: any) => c.name === '__Host-paperdesk');
    f.note('session cookie (value not recorded)', { names: cookies.map((c: any) => c.name), secure: session?.secure, httpOnly: session?.httpOnly, sameSite: session?.sameSite, lasts: session ? session.expires > Date.now() / 1000 + 86400 : false });
    await f.see('a session cookie was set', true, async () => !!session?.value);
    const old = { cookie: `__Host-paperdesk=${session!.value}`, 'x-paperdesk': '1', 'sec-fetch-site': 'same-origin' };
    await f.see('the cookie works before signing out (control)', 200, async () => (await h.api('GET', '/api/ai/usage', old)).status);
    await page.goto(`${h.origin}/#/settings?section=devices`);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await f.see('the sign-in screen returns', [1, true], async () => [await login.count(), await login.getByText('Sign in to your private library.').isVisible()]);
    await page.reload();
    await h.passwordBox(page).waitFor();
    await f.see('after a reload it is still the sign-in screen', 1, () => login.count());
    await f.see('no library after the reload', 0, () => page.getByRole('link', { name: 'Settings' }).count());
    await f.see('a private server request with the old cookie is answered 401', 401, async () => (await h.api('GET', '/api/ai/usage', old)).status);
    await f.see('the browser no longer holds the session cookie', 0, async () => (await context.cookies()).filter((c: any) => c.name === '__Host-paperdesk').length);
    await h.verdict((p) => p.what === 'GET /api/session 401');
  } finally { await h.close(); }
}, { launch: LAUNCH });
