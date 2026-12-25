// For people whose books are in a shop's app: what can come in, what can't, and how. It promises nothing that isn't there.
import type { ReactNode } from "react";

const SHOPS: [name: string, steps: ReactNode[]][] = [
  ["Kindle", [
    <>Most Kindle books are locked: only Kindle apps can open them. Read those there.</>,
    <>Some are sold without a lock. On Amazon’s website, open <b>Content Library</b>. Where a book offers EPUB or PDF, download it and upload it here.</>,
    <>Your highlights are at <b>read.amazon.com/notebook</b>. Choose a book, copy the text, and use Paste here.</>,
  ]],
  ["Kobo", [
    <>On kobo.com, open <b>My Books</b> and use the three dots beside a book to download it.</>,
    <>An <b>EPUB</b> or <b>PDF</b> file can come in here. A file that ends in <b>.acsm</b> means the book is locked. Read it in the Kobo app.</>,
  ]],
  ["Google Play Books", [
    <>On play.google.com/books, use the three dots beside a book and choose <b>Export</b>.</>,
    <>An <b>EPUB</b> or <b>PDF</b> file can come in here. An <b>ACSM</b> file means the book is locked. Read it in the Play Books app.</>,
    <>If Play Books saves your highlights to a Google document, download that as Word and upload it here.</>,
  ]],
];

export function ShopHelp() {
  return (
    <details className="adv optional-fields shops">
      <summary>Books from Kindle, Kobo or Google Play</summary>
      <p className="muted">Shops lock many of the books they sell. Paperdesk can’t open a locked book, and doesn’t try to. This is what does work.</p>
      {SHOPS.map(([name, steps]) => (
        <section key={name} aria-label={name}>
          <h2>{name}</h2>
          <ol>{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
        </section>
      ))}
    </details>
  );
}
