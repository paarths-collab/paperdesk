// Comma-separated files, also as spreadsheets save them again (semicolons or tabs, quotes doubled, Windows line ends).

const MOST_ROWS = 100_000;

/** The separator a file uses: the one found most often outside quotes in its first lines. */
function separatorOf(text: string): string {
  const head = text.slice(0, 4000).replace(/"[^"]*"/g, "");
  const found = [",", ";", "\t"].map((c) => ({ c, n: head.split(c).length - 1 }));
  return found.reduce((a, b) => (b.n > a.n ? b : a)).c;
}

export function parseCsv(text: string, separator = separatorOf(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;
  while (i < n && rows.length < MOST_ROWS) {
    if (text[i] === '"' && !cell) {
      i++;
      for (;;) {
        const q = text.indexOf('"', i);
        if (q < 0) { cell += text.slice(i); i = n; break; }
        cell += text.slice(i, q);
        i = q + 1;
        if (text[i] !== '"') break;
        cell += '"';
        i++;
      }
      continue;
    }
    const c = text[i];
    if (c === separator) { row.push(cell); cell = ""; i++; }
    else if (c === "\n" || c === "\r") {
      row.push(cell);
      rows.push(row);
      row = []; cell = "";
      i += c === "\r" && text[i + 1] === "\n" ? 2 : 1;
    } else { cell += c; i++; }
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((x) => x.trim()));
}

/** Rows as objects, by the names in the header row. */
export function records(rows: string[][]): Record<string, string>[] {
  const head = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
