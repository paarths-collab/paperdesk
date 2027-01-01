// The built page's stylesheet goes to the end of the body. In the head nothing at all is painted until it has arrived,
// so on a line that stops answering the page stays white and the words in index.html are never seen. At the end of the
// body what stands before it is painted, and the app's script still waits for it. src/ui/raiseStyles.ts takes it back
// into the head before the app adds any further stylesheet.
const SHEET = /[ \t]*<link rel="stylesheet"[^>]*>\n?/g;

export function sheetsLast(html) {
  const sheets = html.match(SHEET);
  if (!sheets || !html.includes("</body>")) throw new Error("The built page has no stylesheet or no end of its body to move it to. See scripts/late-styles.mjs.");
  return html.replace(SHEET, "").replace("</body>", () => `${sheets.join("")}</body>`);
}

export function lateStyles() {
  return { name: "late-styles", apply: "build", transformIndexHtml: { order: "post", handler: sheetsLast } };
}
