import { flow, rows, select } from './helpers/harness.ts';
import { setPressed, savedPressed } from './helpers/app.ts';
import { addText, open, filler, act, ask, sidePanel, answers } from './helpers/batch-E.ts';

await flow('I1 the AI settings decide how much of an article a question sends', async (f) => {
  const { page } = await f.reader();
  const m = `i1${Date.now()}`;
  const start = `STARTMARK${m}`, middle = `MIDMARK${m}`, end = `ENDMARK${m}`;
  const sentence = 'The keeper counted seven gulls on the harbour wall that morning.';
  const text = [`# Tide ledger ${m}`, '## Morning', `${start} opens the ledger.`, filler(8, 'A'), '## Noon', filler(3, 'B'), `${middle} stands beside the place being read.`, sentence, filler(4, 'C'), '## Evening', filler(8, 'D'), `${end} closes the ledger.`].join('\n\n');
  f.note('text length in characters', text.length);
  const id = await addText(page, `i1-${m}`, text);
  await answers(['STAND-IN ANSWER ONE', 'STAND-IN ANSWER TWO', 'STAND-IN ANSWER THREE']);
  const panel = sidePanel(page);
  const rounds: [string, string][] = [['My selection', 'ONE'], ['This part', 'TWO'], ['The article', 'THREE']];
  for (const [share, n] of rounds) {
    await setPressed(page, share, true);
    await f.see(`the saved choice is ${share} on a reloaded Settings page`, 'true', () => savedPressed(page, share));
    await open(page, id);
    await act(page, sentence, 'Ask AI');
    await f.see(`${share}: the panel shows About: with the sentence`, true, () => panel.getByText(`About: “${sentence}”`).isVisible());
    await ask(page, `Question ${n}: what did the keeper count?`);
    await f.see(`${share}: the stand-in answer appears`, true, () => panel.getByText(`STAND-IN ANSWER ${n}`).isVisible());
  }
  const sent = await f.aiRequests();
  await f.see('three requests in all', 3, async () => (await f.aiRequests()).length);
  const has = (t: string) => [t.includes(start), t.includes(middle), t.includes(end)];
  await f.check('request 1 (My selection) holds the sentence and the question', [true, true], async () => [sent[0].text.includes(sentence), sent[0].text.includes('Question ONE')]);
  await f.check('request 1 holds no start, middle or end marker', [false, false, false], async () => has(sent[0].text));
  await f.check('request 1 holds no other paragraph of the text', false, async () => /Paragraph [A-D]\d/.test(sent[0].text));
  await f.check('request 2 (This part) holds text around the place', [true, true], async () => [sent[1].text.includes(sentence), sent[1].text.includes(middle)]);
  await f.check('request 2 does not hold both far markers', false, async () => sent[1].text.includes(start) && sent[1].text.includes(end));
  await f.check('request 3 (The article) holds start, middle and end markers', [true, true, true], async () => has(sent[2].text));
  f.note('request lengths', sent.map((r) => r.text.length));
  f.note('markers per request [start, middle, end]', sent.map((r) => has(r.text)));
});
