import { flow } from './helpers/harness.ts';
import { hosted, LAUNCH } from './helpers/batch-A-hosted.ts';
import { editItem, titleAuthor, OFFLINE } from './helpers/batch-A-more.ts';

await flow('S7 changes made on two devices are both kept', async (f) => {
  const h = await hosted(f);
  try {
    const { page: a } = await h.profile('A');
    const { context: cb, page: b } = await h.profile('B');
    await h.signIn(a, { sync: true });
    await h.signIn(b, { sync: true });
    const item = await h.addItem(a, 'S7');
    await f.see('start: the item is on B', true, async () => !!(await h.docRow(b, item.id)), 45_000);
    await h.synced(a);
    await h.synced(b);
    f.allow((p) => OFFLINE.test(p), 'B is deliberately offline');

    await cb.setOffline(true);
    await editItem(h, a, item.id, { title: 'Title changed on A' });
    await h.synced(a);
    await editItem(h, b, item.id, { author: 'Author written on B' });
    await cb.setOffline(false);
    const both = ['Title changed on A', 'Author written on B'];
    await f.see('B holds the new title and the new author', both, () => titleAuthor(h, b, item.id), 45_000);
    await f.see('A holds the new title and the new author', both, () => titleAuthor(h, a, item.id), 45_000);
    for (const [name, page] of [['A', a], ['B', b]] as const) {
      await page.goto(`${h.origin}/#/item/${encodeURIComponent(item.id)}`);
      await f.see(`${name} shows the new title and author`, [true, true], async () => [await page.getByRole('heading', { name: both[0] }).first().isVisible(), await page.getByText(both[1]).first().isVisible()]);
    }

    await h.synced(a);
    await h.synced(b);
    await cb.setOffline(true);
    await editItem(h, a, item.id, { title: 'Second title from A' });
    await h.synced(a);
    await editItem(h, b, item.id, { title: 'Second title from B' });
    await cb.setOffline(false);
    await f.see('B holds A’s title', 'Second title from A', async () => (await h.docRow(b, item.id))?.title, 45_000);
    await h.synced(b);
    await h.synced(a);
    await f.see('A still holds A’s title', 'Second title from A', async () => (await h.docRow(a, item.id))?.title);
    for (const [name, page] of [['A', a], ['B', b]] as const) {
      await page.goto(`${h.origin}/#/item/${encodeURIComponent(item.id)}`);
      await f.see(`${name} shows A’s title`, true, () => page.getByRole('heading', { name: 'Second title from A' }).first().isVisible());
    }
    await b.goto(`${h.origin}/#/recovery`);
    const clash = b.locator('.recovery-clash');
    await f.see('B Recovery lists the item under Changed on two devices', [true, 1], async () => [await b.getByRole('heading', { name: 'Changed on two devices' }).isVisible(), await clash.count()]);
    await f.see('with B’s title and a Bring back button', [true, true], async () => [(await clash.textContent())!.includes('Second title from B'), await clash.getByRole('button', { name: /^Bring back title:/ }).isVisible()]);

    const { page: c } = await h.profile('C');
    await h.signIn(c, { sync: true });
    await f.see('a fresh profile has A’s title and B’s author', ['Second title from A', 'Author written on B'], () => titleAuthor(h, c, item.id), 45_000);
    await h.verdict((p) => OFFLINE.test(p.what));
  } finally { await h.close(); }
}, { launch: LAUNCH });
