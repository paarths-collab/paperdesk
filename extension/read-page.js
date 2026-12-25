// The two functions that run inside the page the person is looking at (scripting.executeScript copies them there, so
// they can use nothing from outside themselves). They read; they never change the page.

/** What the popup needs to know before anything is saved. */
export function lookAtPage() {
  return {
    address: location.href,
    title: document.title,
    type: document.contentType,
    pdf: !!document.querySelector('body > embed[type="application/pdf"]'),
    selection: String(getSelection()).replace(/\s+/g, " ").trim().slice(0, 160),
    paperdesk: !!document.querySelector('link[rel="manifest"][href="/manifest.webmanifest"]')
      && !!document.querySelector('meta[name="apple-mobile-web-app-title"][content="Paperdesk"]'),
  };
}

/**
 * The page as it is now, or only the words selected in it (`part`). A page above `light` characters goes without its
 * scripts and styles, which hold nothing to read; above `most` it doesn't go at all.
 */
export function readPage(part, light, most) {
  const about = { url: location.href, title: document.title };

  const insideOf = (el) => el.shadowRoot
    ?? (el.localName.includes("-") ? el.openOrClosedShadowRoot ?? globalThis.chrome?.dom?.openOrClosedShadowRoot?.(el) : null) ?? el;
  /** A copy with the insides of web components in their place: outerHTML leaves them out, though the person sees them. */
  const copyOf = (node) => {
    if (node.nodeType !== 1) return node.cloneNode(false);
    const slotted = node.localName === "slot" ? node.assignedNodes() : [];
    const copy = node.localName === "slot" ? document.createDocumentFragment() : node.cloneNode(false);
    for (const child of slotted.length ? slotted : insideOf(node).childNodes) copy.append(copyOf(child));
    return copy;
  };

  /** The selected words with what they are: part of a list stays a list, a line of a heading a heading. */
  const selected = () => {
    const chosen = getSelection(), box = document.createElement("div");
    for (let i = 0; i < chosen.rangeCount; i++) {
      const range = chosen.getRangeAt(i);
      let words = range.cloneContents();
      let around = range.commonAncestorContainer;
      if (around.nodeType !== 1) around = around.parentElement;
      for (; around && !around.matches("html, body, main, article, section, div"); around = around.parentElement) {
        const wrap = around.cloneNode(false);
        wrap.append(words);
        words = wrap;
      }
      const bit = document.createElement("div");
      bit.append(words);
      if (bit.querySelector("p, h1, h2, h3, h4, h5, h6, ul, ol, li, blockquote, pre, table, figure, div")) box.append(bit);
      else { const p = document.createElement("p"); p.append(...bit.childNodes); box.append(p); }
    }
    return box.innerHTML;
  };

  let html, plain = false;
  if (part === "selection") html = selected();
  else if (/^text\/(plain|markdown)/.test(document.contentType)) { plain = true; html = document.body.textContent; }
  else {
    const copy = copyOf(document.documentElement);
    html = copy.outerHTML;
    if (html.length > light) {
      for (const el of copy.querySelectorAll('script:not([type="application/ld+json"]), style')) el.remove();
      html = copy.outerHTML;
    }
  }
  return html.length > most ? { tooBig: true } : { ...about, part, html, plain };
}
