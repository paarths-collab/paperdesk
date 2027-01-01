import { flow } from './helpers/harness.ts';
import { go } from './helpers/batch-F.ts';
const TABS: [string, string[]][] = [['Appearance', ['appearance', 'colours']], ['Reading', ['reading', 'learning', 'shortcuts']], ['AI and privacy', ['ai', 'privacy', 'voice']], ['Backup and storage', ['backup', 'storage']], ['Capture', ['capture', 'letters', 'connect']], ['Sync', ['devices']]];
await flow('U2 settings section links open the right tab', async (f) => {
  const { page } = await f.reader();
  const nav = page.getByRole('navigation', { name: 'Settings' });
  const current = () => nav.locator('[aria-current="page"]').allInnerTexts().then((t: string[]) => t.map((x) => x.trim()));
  const shown = () => page.evaluate(() => Array.from(document.querySelectorAll('main section[id]')).filter((e) => (e as HTMLElement).checkVisibility()).map((e) => e.id));
  const inView = (id: string) => page.evaluate((id: string) => { const r = document.getElementById(id)!.getBoundingClientRect(); return r.top >= -5 && r.top < innerHeight * 0.6; }, id);
  for (const [section, tab] of [['privacy', 'AI and privacy'], ['storage', 'Backup and storage'], ['connect', 'Capture']] as const) {
    await go(page, '#/');
    await go(page, `#/settings?section=${section}`);
    await f.see(`section=${section}: tab '${tab}' is current`, [tab], current);
    await f.see(`section=${section}: that section is scrolled into view`, true, () => inView(section));
  }
  await f.see("section=connect: 'Connect other apps' is open", true, () => page.locator('#connect details').first().evaluate((d: any) => d.open));
  await go(page, '#/');
  await go(page, '#/settings?section=nonsense');
  await f.see('section=nonsense: Appearance', ['Appearance'], current);
  for (const [tab, ids] of TABS) {
    await nav.getByRole('link', { name: tab, exact: true }).click();
    await f.see(`${tab}: is current`, [tab], current);
    await f.see(`${tab}: shows its own sections only`, ids, shown);
  }
});
