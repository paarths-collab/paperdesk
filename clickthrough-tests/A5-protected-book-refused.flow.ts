import { flow, rows, BASE } from './helpers/harness.ts';
import { epub, live, lockedKindle } from './helpers/batch-B.ts';

await flow('A5', async (f) => {
  const m = `a5${Date.now()}`;
  const { page } = await f.reader();
  await page.goto(`${BASE}/#/add?tab=file`);
  const picker = page.locator('main input[type=file]').first();
  const lock = '<?xml version="1.0"?><encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><enc:CipherData><enc:CipherReference URI="OPS/c1.xhtml"/></enc:CipherData></enc:EncryptedData></encryption>';
  await picker.setInputFiles({ name: `locked-${m}.epub`, mimeType: 'application/epub+zip', buffer: epub(`Locked book ${m}`, m, { 'META-INF/encryption.xml': lock }) });
  const said = () => page.locator('main').innerText();
  await f.see('the message says the book is copy-protected and where to read it', [true, true], async () => { const t = await said(); return [t.includes('This book is copy-protected.'), t.includes('please read it in')]; });
  await f.see('there is no preview', 0, () => page.locator('.result:visible').count());
  await picker.setInputFiles({ name: `locked-${m}.azw3`, mimeType: 'application/octet-stream', buffer: lockedKindle() });
  await f.see('the Kindle message shows', true, async () => (await said()).includes('This Kindle book is copy-protected, so Paperdesk can’t open it.'));
  const bring = page.getByRole('link', { name: 'Bring highlights' }).or(page.getByRole('button', { name: 'Bring highlights' }));
  await f.see('with a Bring highlights button', 1, () => bring.count());
  await f.see('still no preview', 0, () => page.locator('.result:visible').count());
  f.note('screen text', await said());
  await bring.click();
  await f.see('the From another reader screen opens', true, () => page.getByRole('heading', { level: 1, name: 'From another reader' }).isVisible());
  await page.reload();
  await f.see('the library stays empty', 0, async () => live(await rows(page, 'docs')).length);
});
