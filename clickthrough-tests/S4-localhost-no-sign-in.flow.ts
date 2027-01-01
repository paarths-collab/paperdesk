import { flow, rows, BASE } from './helpers/harness.ts';
import { go } from './helpers/batch-F.ts';
await flow('S4 localhost opens without a sign-in', async (f) => {
  const port = new URL(BASE).port;
  for (const host of ['localhost', '127.0.0.1']) {
    const base = `http://${host}:${port}`;
    const { page } = await f.reader();
    await go(page, '#/', base);
    await f.see(`${host}: Home opens at once`, true, () => page.getByRole('heading', { name: 'Today' }).isVisible());
    await f.see(`${host}: no Password field`, 0, () => page.locator('input[type=password]:visible').count());
    await go(page, '#/library', base);
    await f.see(`${host}: the Library opens`, true, () => page.getByRole('heading', { name: 'Library', level: 1 }).isVisible());
    await go(page, '#/settings?section=devices', base);
    await f.see(`${host}: 'Off · Saved in this browser'`, true, () => page.getByText('Off · Saved in this browser', { exact: true }).isVisible());
    await f.see(`${host}: Turn on sync, and no Sign out button`, [1, 0], async () => [await page.getByRole('button', { name: 'Turn on sync' }).count(), await page.getByRole('button', { name: 'Sign out' }).count()]);
    await f.see(`${host}: still no Password field`, 0, () => page.locator('input[type=password]:visible').count());
    await f.see(`${host}: read-only, nothing stored`, [0, 0], async () => [(await rows(page, 'docs')).length, (await rows(page, 'notes')).length]);
  }
});
