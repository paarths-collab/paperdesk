/**
 * The built page ends with its stylesheet, so that its first words can be painted without it (scripts/late-styles.mjs).
 * Stylesheets count in the order they stand in, and every one the app adds goes into the head, so this one has to be
 * there first. A copy is put in: moving the element itself would leave the page unstyled until it had loaded again.
 */
export function raiseStyles(doc: Document = document): void {
  for (const link of doc.body.querySelectorAll<HTMLLinkElement>(':scope > link[rel="stylesheet"]')) {
    const copy = link.cloneNode() as HTMLLinkElement;
    copy.addEventListener("load", () => link.remove(), { once: true });
    doc.head.insertBefore(copy, doc.head.querySelector('style, link[rel="stylesheet"]'));
  }
}
