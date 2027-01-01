// Steps and made-up fixtures shared by batch B's flows. Only the normal interface is used; every file is synthetic.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { BASE } from './harness.ts';
import { startServer } from './servers.ts';

// ── Items ──
export const paragraphs = (marker: string, n = 4) => Array.from({ length: n }, (_, i) =>
  `Paragraph ${i + 1} of the made-up piece ${marker} tells of an ordinary afternoon by the harbour. The shops were open, the street was quiet and nobody was in any hurry to leave before the lamps came on.`);

export const idOf = (url: string) => decodeURIComponent(url.split(/#\/(?:read|item)\//)[1].split(/[?/]/)[0]);

/** Add → Upload a file → Save & read, with one file. Returns the new item's id. */
export async function addFile(page: any, name: string, content: string | Buffer, mimeType = 'text/markdown', base = BASE) {
  await page.goto(`${base}/#/add?tab=file`);
  await page.locator('main input[type=file]').first().setInputFiles({ name, mimeType, buffer: Buffer.from(content) });
  await page.locator('.result').waitFor();
  await page.getByRole('button', { name: 'Save & read' }).first().click();
  await page.waitForURL(/#\/read\//);
  await page.locator('article').first().waitFor();
  return idOf(page.url());
}

export const addMd = (page: any, title: string, body: string, base = BASE) => addFile(page, `${title}.md`, `# ${title}\n\n${body}`, 'text/markdown', base);

/** Live (not deleted) rows of the library. */
export const live = (list: any[]) => list.filter((r) => !r.deleted && !r.deletedAt);

// ── Files ──
export function zip(files: Record<string, string | Buffer>): Buffer {
  const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
  const body: Buffer[] = [], list: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content), label = Buffer.from(name);
    const facts = Buffer.concat([u16(0x800), u16(0), u32(0), u32(crc32(data)), u32(data.length), u32(data.length), u16(label.length), u16(0)]);
    list.push(Buffer.concat([u32(0x02014b50), u16(20), u16(20), facts, u16(0), u16(0), u16(0), u32(0), u32(at), label]));
    const local = Buffer.concat([u32(0x04034b50), u16(20), facts, label, data]);
    body.push(local);
    at += local.length;
  }
  const index = Buffer.concat(list), n = list.length;
  return Buffer.concat([...body, index, u32(0x06054b50), u16(0), u16(0), u16(n), u16(n), u32(index.length), u32(at), u16(0)]);
}

/** A small RGB picture: coloured bands, so that it is plainly visible. */
export function png(width = 320, height = 180): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
    const typed = Buffer.concat([Buffer.from(type), data]), sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(typed) >>> 0);
    return Buffer.concat([head, typed, sum]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const line = (y: number) => Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: width }, (_, x) => [(x * 3) % 256, (y * 5) % 256, 120]).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, (_, y) => line(y))))), chunk('IEND', Buffer.alloc(0))]);
}

const container = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
const xhtml = (body: string) => `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>part</title></head><body>${body}</body></html>`;

/** A two-chapter EPUB 3 with a footnote and a picture; `extra` adds files such as META-INF/encryption.xml. */
export function epub(title: string, marker: string, extra: Record<string, string> = {}): Buffer {
  const text = (n: number) => paragraphs(`${marker}-chapter${n}`, 3).map((p) => `<p>${p}</p>`).join('');
  return zip({
    mimetype: 'application/epub+zip',
    'META-INF/container.xml': container,
    'OPS/book.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:${marker}</dc:identifier><dc:title>${title}</dc:title><dc:language>en</dc:language><dc:creator>Synthetic Writer</dc:creator></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/><item id="p" href="picture.png" media-type="image/png"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`,
    'OPS/nav.xhtml': xhtml('<nav epub:type="toc"><ol><li><a href="c1.xhtml">The First Chapter</a></li><li><a href="c2.xhtml">The Second Chapter</a></li></ol></nav>'),
    'OPS/c1.xhtml': xhtml(`<h1>The First Chapter</h1><p>EPUBONE ${marker} opens the first chapter with a note.<a epub:type="noteref" href="#n1">1</a></p>${text(1)}<p><img src="picture.png" alt="synthetic bands"/></p><aside epub:type="footnote" id="n1"><p>FOOTNOTE ${marker} explains the note.</p></aside>`),
    'OPS/c2.xhtml': xhtml(`<h1>The Second Chapter</h1><p>EPUBTWO ${marker} opens the second chapter.</p>${text(2)}`),
    'OPS/picture.png': png(),
    ...extra,
  });
}

export function docx(title: string, sentences: string[]): Buffer {
  const p = (t: string, style = '') => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
  return zip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p(title, 'Title')}${sentences.map((s) => p(s)).join('')}</w:body></w:document>`,
  });
}

export function pdf(lines: string[]): Buffer {
  const content = `BT /F1 12 Tf 60 760 Td 18 TL ${lines.map((l) => `(${l.replace(/[()\\]/g, '')}) Tj T*`).join(' ')} ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${content.length} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** A Kindle (MOBI) file whose header says it is encrypted. */
export function lockedKindle(): Buffer {
  const record0 = Buffer.alloc(248);
  record0.writeUInt16BE(1, 0); record0.writeUInt32BE(100, 4); record0.writeUInt16BE(1, 8); record0.writeUInt16BE(4096, 10); record0.writeUInt16BE(2, 12);
  record0.write('MOBI', 16); record0.writeUInt32BE(232, 20); record0.writeUInt32BE(65001, 28); record0.writeUInt32BE(6, 36);
  const head = Buffer.alloc(78 + 16 + 2);
  head.write('synthetic-locked'); head.write('BOOKMOBI', 60); head.writeUInt16BE(2, 76);
  head.writeUInt32BE(head.length, 78); head.writeUInt32BE(head.length + record0.length, 86);
  return Buffer.concat([head, record0, Buffer.alloc(100, 7)]);
}

// ── A copy of Paperdesk with a made-up web ──
export type Pages = Record<string, { status?: number; type?: string; body?: string; base64?: string; delay?: number }>;
export async function startSite(name: string, pages: Pages, env: Record<string, string> = {}) {
  const server = await startServer(name, { AI_BASE_URL: `${process.env.CT_AI_URL}/v1`, AI_FORM: 'chat', AI_MODEL_QUICK: 'stand-in', AI_NAME: 'Stand-in', ...env }, { script: join(import.meta.dirname, 'batch-B-site.mjs') });
  const set = (next: Pages) => writeFileSync(join(server.dir, 'site.json'), JSON.stringify(next));
  set(pages);
  /** The requests Paperdesk's server made for one address. */
  const hits = (url: string) => server.output().split('\n').filter((l) => l.startsWith('SITE ') && l.split(' ')[3] === url).length;
  const log = () => server.output().split('\n').filter((l) => l.startsWith('SITE '));
  return { ...server, set, hits, log };
}

export const article = (title: string, marker: string, picture = '') => `<!doctype html><html lang="en"><head><title>${title}</title><meta property="og:title" content="${title}"></head><body><header><a href="/">Synthetic Stories</a></header><article><h1>${title}</h1><p>OPENING ${marker} begins the made-up article.</p>${paragraphs(marker, 3).map((p) => `<p>${p}</p>`).join('')}${picture ? `<figure><img src="${picture}" width="320" height="180" alt="synthetic bands"></figure>` : ''}${paragraphs(`${marker}-later`, 3).map((p) => `<p>${p}</p>`).join('')}<p>CLOSING ${marker} ends it.</p></article><footer>Made up for a test.</footer></body></html>`;

// ── Reader ──
/** Selects words in the open article and presses a button of the selection menu. */
export async function onSelection(page: any, words: string, button: string) {
  await page.evaluate((words: string) => {
    const walk = document.createTreeWalker(document.querySelector('article')!, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
      const at = node.data.indexOf(words);
      if (at < 0) continue;
      node.parentElement!.scrollIntoView({ block: 'center' });
      getSelection()!.setBaseAndExtent(node, at, node, at + words.length);
      return;
    }
    throw new Error(`Not in the text: ${words}`);
  }, words);
  await page.getByRole('toolbar', { name: 'Selection actions' }).getByRole('button', { name: button, exact: true }).click();
}

/** A row of the Library, by its title. */
export const libraryTitle = (page: any, title: string) => page.getByRole('heading', { level: 3, name: title }).getByRole('link');
export async function openLibrary(page: any, base = BASE) {
  await page.goto(`${base}/#/inbox`);
  await page.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
}
