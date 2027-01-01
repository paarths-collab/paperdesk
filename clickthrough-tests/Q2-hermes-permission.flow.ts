import { flow, rows } from './helpers/harness.ts';
import { startServer } from './helpers/servers.ts';
import { startHermes } from './helpers/batch-E-hermes.mjs';
import { addText, open, filler, standInEnv, watchOrigin } from './helpers/batch-E.ts';

await flow('Q2 Hermes coaches only while allowed', async (f) => {
  const hermes = await startHermes();
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    server = await startServer('q2', { ...standInEnv(), HERMES_BASE_URL: hermes.base, HERMES_API_KEY: 'dummy-hermes-key' });
    const url = server.url, problems: string[] = [];
    const { page } = await f.reader();
    watchOrigin(page, url, problems);
    await page.goto(`${url}/#/settings?section=learning`);
    await page.getByText('Hermes reading coach').first().click();
    const use = page.getByRole('button', { name: 'Use Hermes', exact: true });
    await use.click();
    await f.see('Use Hermes is on', 'true', () => use.getAttribute('aria-pressed'));
    const m = `q2${Date.now()}`, title = `Tide almanac ${m}`;
    const id = await addText(page, m, [`# ${title}`, '## One', 'The tide keeps its own timetable, and sailors learn it by heart. They plan every departure around the water.', filler(3, 'A'), '## Two', filler(3, 'B'), '## Three', filler(3, 'C')].join('\n\n'), url);
    const guide = page.getByRole('complementary', { name: 'Reading guide' });
    const coach = async () => {
      await page.locator('article p').first().waitFor();
      const tab = guide.getByRole('button', { name: 'Coach', exact: true });
      const chip = page.getByRole('button', { name: 'Reading guide', exact: true });
      await chip.waitFor();
      if (!(await tab.isVisible())) await chip.click();
      await tab.click();
    };
    const heading = (name: string) => () => guide.getByRole('heading', { name, exact: true }).isVisible();
    const visit = guide.getByRole('button', { name: 'Allow automatic coaching this visit' });
    const forItem = guide.getByRole('button', { name: 'Allow automatic coaching for this item' });
    const grants = async () => (await rows(page, 'meta')).filter((r: any) => JSON.stringify(r).includes('hermes:allow:')).length;
    const readOn = async () => {
      await page.getByText('Paragraph C3', { exact: false }).scrollIntoViewIfNeeded();
      await page.waitForTimeout(4000);
      await page.locator('article p').first().scrollIntoViewIfNeeded();
    };

    await coach();
    await readOn();
    await f.see("'Coach me as I read' with the allow button", [true, true], async () => [await heading('Coach me as I read')(), await visit.isVisible()]);
    await f.see('no Hermes request before allowing', 0, async () => hermes.requests.length);
    await visit.click();
    await f.see("'Hermes is on for this visit'", true, heading('Hermes is on for this visit'));
    await guide.getByRole('button', { name: 'Coach this paragraph' }).click();
    await f.see('a suggestion with insight, question and exercise', [true, true, true], async () => [await guide.getByText('STAND-IN INSIGHT').isVisible(), await guide.getByText('STAND-IN CHALLENGE').isVisible(), await guide.getByText('STAND-IN EXERCISE').isVisible()]);
    await f.see('one request, for the coached paragraph', 1, async () => hermes.requests.length);
    f.note('passage sent', hermes.requests[0].input.passage);
    await guide.getByRole('button', { name: 'Stop coaching' }).click();
    await f.see('after Stop coaching the allow button is back', true, () => visit.isVisible());
    await readOn();
    await f.see('no request after Stop coaching', 1, async () => hermes.requests.length);

    await page.reload();
    await coach();
    await f.see('after reload permission must be given again', [true, true], async () => [await heading('Coach me as I read')(), await visit.isVisible()]);
    await readOn();
    await f.see('no request after reload without permission', 1, async () => hermes.requests.length);

    await guide.getByRole('switch', { name: /^Remember for this item/ }).or(guide.getByRole('button', { name: /^Remember for this item/ })).click();
    await forItem.click();
    await f.see('a grant is stored (positive control)', 1, grants);
    await page.reload();
    await coach();
    await f.see("'Hermes is on for this item' after reload", true, heading('Hermes is on for this item'));
    const before = hermes.requests.length;
    f.note('requests before revoking', before);

    await page.goto(`${url}/#/settings?section=learning`);
    await page.getByText('Hermes reading coach').first().click();
    await page.getByRole('button', { name: `Stop coaching for ${title}` }).click();
    await f.see('no grant is left after revoking', 0, grants);
    await open(page, id, url);
    await coach();
    await f.see('Coach asks for permission again', true, () => heading('Coach me as I read')());
    await f.see('an allow button is offered', true, async () => (await visit.isVisible()) || (await forItem.isVisible()));
    await readOn();
    await f.see('no request after revoking', before, async () => hermes.requests.length);
    await f.see('requests happened only for the one paragraph coached while allowed', 1, async () => hermes.requests.length);
    await f.see('no failed requests on the test server', [], async () => problems);
  } finally {
    await server?.stop();
    await hermes.stop();
  }
});
