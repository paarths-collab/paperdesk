import { flow } from './helpers/harness.ts';
import { hosted, LAUNCH } from './helpers/batch-A-hosted.ts';
import { liveDocs } from './helpers/batch-A-more.ts';

await flow('S8 removal, restore and delete for good reach the other device', async (f) => {
  const h = await hosted(f);
  try {
    const { page: a } = await h.profile('A');
    const { page: b } = await h.profile('B');
    await h.signIn(a, { sync: true });
    await h.signIn(b, { sync: true });
    const item = await h.addItem(a, 'S8');
    const listed = (page: any) => page.getByRole('button', { name: `More actions for “${item.title}”` }).count();
    const trash = (page: any) => page.locator('.recovery-list li').filter({ has: page.getByRole('button', { name: `Delete for good: ${item.title}` }) });
    await b.goto(`${h.origin}/#/library`);
    await f.see('start: B lists the item', 1, () => listed(b), 45_000);
    await h.synced(a);
    const remove = async () => {
      await a.goto(`${h.origin}/#/library`);
      a.once('dialog', (d: any) => void d.accept());
      await a.getByRole('button', { name: `More actions for “${item.title}”` }).click();
      await a.getByRole('menuitem', { name: 'Remove from library' }).or(a.getByRole('button', { name: 'Remove from library' })).first().click();
      await f.see('A no longer lists the item', 0, () => listed(a));
      await h.synced(a);
    };

    await remove();
    await f.see('B’s library loses the item', 0, () => listed(b), 45_000);
    await b.goto(`${h.origin}/#/recovery`);
    await f.see('B Recovery > Trash lists it', 1, () => trash(b).count());
    await trash(b).getByRole('button', { name: 'Restore', exact: true }).click();
    await a.goto(`${h.origin}/#/library`);
    await f.see('A’s library has the item again', 1, () => listed(a), 45_000);
    await h.synced(a);
    await h.synced(b);

    await remove();
    await f.see('before deleting for good, B has it in Trash', 1, () => trash(b).count(), 45_000);
    await a.goto(`${h.origin}/#/recovery`);
    await trash(a).getByRole('button', { name: `Delete for good: ${item.title}` }).click();
    await a.getByRole('dialog').getByRole('button', { name: 'Delete for good', exact: true }).click();
    await f.see('it leaves Trash on A', 0, () => trash(a).count());
    await h.synced(a);
    await f.see('it leaves Trash on B', 0, () => trash(b).count(), 45_000);
    await b.goto(`${h.origin}/#/library`);
    await f.see('and is not in B’s library', 0, () => listed(b));

    const { page: c } = await h.profile('C');
    await h.signIn(c, { sync: true });
    await h.synced(c);
    await c.goto(`${h.origin}/#/library`);
    await f.see('fresh profile has no such item', [0, 0], async () => [await listed(c), await liveDocs(c, item.id)]);
    await c.goto(`${h.origin}/#/recovery`);
    await f.see('fresh profile has no Trash entry for it', [true, 0], async () => [await c.getByRole('heading', { name: 'Trash' }).isVisible(), await trash(c).count()]);
    await h.verdict();
  } finally { await h.close(); }
}, { launch: LAUNCH });
