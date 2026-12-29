/* The reader engine: highlights, notes, the selection toolbar, read-aloud and reading position.
   Ported from prototypes/kit.js (with all its fixes). Highlights and notes are anchored to the
   exact words (offset + surrounding text) and drawn with the CSS Custom Highlight API, so the
   article's HTML is never changed.

   What changed from the prototype: nothing is kept in localStorage. Highlights, the reading
   position and settings come in through create() and go out through callbacks; updates from other
   tabs and devices come back in through api.setHighlights() / api.setSettings(). Everything the
   engine adds to the page (listeners, observers, timers, elements, its <style>) is removed by
   api.destroy(), so React can mount and unmount it freely. Types: kit.d.ts. */

import { HL_COLORS, HL_PAGES, canonColor, hlTone, validColors } from "../lib/palette";

// ── Small helpers ─────────────────────────────────────────────────────
export const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1.2"/><rect x="14" y="4" width="4" height="16" rx="1.2"/>',
  sparkles: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z"/>',
  highlight: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  note: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  chart: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V8M18 17v-3"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  headphones: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  rewind: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  forward: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  focus: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  send: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  type: '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  notepad: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/>',
  sendnote: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5"/><path d="M14 3v6h6v3"/><path d="M15 19h6M18 16l3 3-3 3"/>',
  layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  clip: '<path d="M21 12.5 12.6 21a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8"/>',
  arrow: '<path d="M7 17 17 7M8 7h9v9"/>',
  auto: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
};
export const FILLED_ICONS = new Set(["play", "pause"]);
export function icon(name, cls = "") {
  const paint = FILLED_ICONS.has(name)
    ? 'fill="currentColor" stroke="none"'
    : 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
  return `<svg class="i ${cls}" viewBox="0 0 24 24" ${paint} aria-hidden="true">${ICONS[name] || ""}</svg>`;
}
const supportsHL = () => typeof CSS !== "undefined" && !!CSS && "highlights" in CSS && typeof Highlight !== "undefined";
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const countWords = (s) => (s.trim().match(/\S+/g) || []).length;
export const short = (s, n) => {
  s = String(s).replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s;
};
const el = (doc, html) => { const t = doc.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const uid = () => {
  try { if (globalThis.crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID(); } catch { /* not a secure context */ }
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
};
// Binary search: the first i from lo up to hi where ok(i) holds, for ok false…false true…true (hi if none).
const firstWhere = (lo, hi, ok) => { while (lo < hi) { const m = (lo + hi) >> 1; if (ok(m)) hi = m; else lo = m + 1; } return lo; };

// ── Base styles for what the engine puts on the page (pages set the colours through CSS variables) ──
const BASE_CSS = `
:root{--chart-1:var(--accent);--chart-2:var(--sw-mint);--chart-3:var(--sw-orange);--chart-4:var(--sw-pink);--chart-5:var(--sw-cyan);--chart-6:var(--sw-purple)}
::selection{background-color:color-mix(in srgb,var(--accent) 24%,transparent);color:inherit}
.i{width:18px;height:18px;flex:none;display:block}
.kit-toolbar{position:absolute;z-index:60;display:flex;flex-direction:column;max-width:calc(100vw - 16px);box-sizing:border-box;padding:4px;border-radius:var(--kit-radius,10px);background:var(--kit-bg);color:var(--kit-fg);box-shadow:var(--kit-shadow,0 12px 32px rgba(0,0,0,.28));border:1px solid var(--kit-border,transparent);font:500 13px/1 var(--ui-font,system-ui);white-space:nowrap;opacity:0;visibility:hidden;transform:translateY(4px);transition:opacity .14s,transform .14s,visibility 0s .14s;pointer-events:none;user-select:none;-webkit-user-select:none}
.kit-toolbar.is-open{opacity:1;visibility:visible;transform:none;transition-delay:0s;pointer-events:auto}
.kit-toolbar button{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;padding:7px 9px;border-radius:calc(var(--kit-radius,10px) - 4px)}
.kit-toolbar button[hidden]{display:none}
.kit-toolbar button:hover,.kit-toolbar button:focus-visible,.kit-toolbar button[aria-expanded=true]{background:var(--kit-hover,rgba(255,255,255,.13))}
.kit-toolbar button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
.kit-toolbar .i{width:16px;height:16px}
.kit-toolbar .kit-swatch{padding:7px 4px}
.kit-main{display:flex;align-items:center;gap:1px}
.kit-main button{flex:1;justify-content:center}
.kit-extra{display:grid;grid-template-columns:1fr 1fr;gap:1px;margin-top:4px;padding-top:4px;border-top:1px solid var(--kit-sep,rgba(255,255,255,.2))}
.kit-extra[hidden]{display:none}
.kit-colors{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 5px 0 9px}
.kit-swatches{display:flex;align-items:center}
.kit-swatch::before{content:"";display:block;width:14px;height:14px;border-radius:50%;background:var(--sw);box-shadow:inset 0 0 0 1px rgba(0,0,0,.12)}
@media (max-width:560px),(pointer:coarse){.kit-toolbar button{min-height:44px;box-sizing:border-box}.kit-toolbar .kit-swatch{padding:0 10px}}
@media (max-width:560px){.kit-main button{flex-direction:column;justify-content:center;gap:5px;padding:6px 8px;min-width:68px}}
.kit-pop .kit-tag{font-size:12px;color:var(--muted);display:inline-flex;align-items:center;gap:4px}
.kit-pop .kit-row.wrap{flex-wrap:wrap}
.kit-pop{position:absolute;z-index:62;width:min(320px,calc(100vw - 24px));padding:14px;border-radius:12px;background:var(--surface);color:var(--ink);border:1px solid var(--rule);box-shadow:0 18px 50px rgba(0,0,0,.2);font:14px/1.45 var(--ui-font);box-sizing:border-box}
.kit-pop textarea{display:block;width:100%;min-height:84px;resize:vertical;border:1px solid var(--rule);border-radius:8px;background:var(--bg);color:var(--ink);padding:10px;font:inherit;font-size:16px;box-sizing:border-box;outline-offset:1px}
.kit-pop .kit-quote{margin:0 0 10px;color:var(--muted);font-family:var(--read-font);font-style:italic;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.kit-pop .kit-row{display:flex;align-items:center;gap:4px;margin-top:10px}
.kit-pop .kit-swatch{all:unset;cursor:pointer;padding:5px;border-radius:50%}
.kit-pop .kit-swatch[aria-pressed=true]{box-shadow:0 0 0 2px var(--ink)}
.kit-pop.kit-meaning{max-height:min(420px,calc(100vh - 16px));overflow:auto;overscroll-behavior:contain;outline:none}
.kit-meaning .kit-asked{margin:0 0 8px;font:600 17px/1.3 var(--read-font);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.kit-meaning .kit-said{margin:0;font-size:15px;line-height:1.5;white-space:pre-line;overflow-wrap:anywhere}
.kit-meaning .kit-own{margin:8px 0 0;font-size:14px;opacity:.85;white-space:pre-line;overflow-wrap:anywhere}
.kit-meaning .kit-wait{margin:0;color:var(--muted)}
.kit-meaning .kit-tag{margin:8px 0 0}
.kit-meaning .kit-row{margin:8px -11px -6px}
.kit-meaning .kit-btn:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
@media (max-width:560px),(pointer:coarse){.kit-meaning .kit-btn{min-height:44px;box-sizing:border-box}}
.kit-btn{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;padding:8px 11px;border-radius:8px;font:500 13px/1 var(--ui-font);color:var(--ink)}
.kit-btn:hover,.kit-btn:focus-visible{background:color-mix(in srgb,var(--ink) 8%,transparent)}
.kit-btn.primary,.kit-btn.primary:hover{background:var(--accent);color:var(--on-accent)}
.kit-btn.danger{color:var(--danger)}
.kit-btn .i{width:16px;height:16px}
.kit-spacer{flex:1}
.kit-toast{position:fixed;left:50%;top:18px;transform:translate(-50%,-8px);opacity:0;z-index:95;padding:10px 16px;border-radius:999px;background:var(--kit-bg);color:var(--kit-fg);font:500 13px/1 var(--ui-font);transition:.2s;pointer-events:none}
.kit-toast.is-on{opacity:1;transform:translate(-50%,0)}
.kit-toast.is-on:has(button){pointer-events:auto;padding:5px 6px 5px 16px}
.kit-toast button{all:unset;cursor:pointer;margin-left:10px;padding:8px 12px;border-radius:999px;font-weight:650;text-decoration:underline;text-underline-offset:3px}
.kit-toast button:hover{background:var(--kit-hover,rgba(255,255,255,.13))}
.kit-toast button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
::highlight(kit-note){text-decoration:underline dotted;text-underline-offset:5px}
::highlight(kit-meaning){text-decoration-line:underline;text-decoration-style:solid;text-decoration-thickness:1px;text-decoration-color:color-mix(in srgb,var(--ink) 50%,transparent);text-underline-offset:3px}
::highlight(kit-active){background-color:color-mix(in srgb,var(--ink) 14%,transparent);text-decoration-line:underline;text-decoration-style:solid;text-decoration-thickness:2px;text-decoration-color:var(--ink);text-underline-offset:5px}
::highlight(kit-flash){background-color:color-mix(in srgb,var(--accent) 34%,transparent)}
::highlight(kit-innotes){text-decoration-line:underline;text-decoration-style:solid;text-decoration-thickness:2px;text-decoration-color:var(--accent);text-underline-offset:7px}
::highlight(kit-find){background-color:color-mix(in srgb,var(--accent) 22%,transparent)}
::highlight(kit-find-now){background-color:color-mix(in srgb,var(--accent) 48%,transparent)}
::highlight(kit-word){background-color:color-mix(in srgb,var(--accent) 34%,transparent)}
.rp{display:flex;flex-direction:column;height:100%;min-height:0;font:15px/1.5 var(--ui-font);color:var(--ink)}
.rp-tabs{display:flex;align-items:center;gap:2px;padding:6px 10px 0;border-bottom:1px solid var(--rule);flex:none;overflow-x:auto}
.rp-tabs button{all:unset;cursor:pointer;padding:12px 8px;font:500 13px/1 var(--ui-font);color:var(--muted);border-bottom:2px solid transparent;margin-bottom:-1px;display:inline-flex;gap:6px;align-items:center;white-space:nowrap}
.rp-tabs button[aria-selected=true]{color:var(--accent);border-color:var(--accent)}
.rp-tabs .rp-close{margin-left:auto;border:0;padding:8px}
.rp-count:not(:empty){font-size:11px;padding:2px 6px;border-radius:99px;background:color-mix(in srgb,var(--ink) 10%,transparent)}
.rp-body{flex:1;min-height:0;overflow:auto;padding:18px 20px 24px;overscroll-behavior:contain}
.rp-label{font:600 11px/1 var(--ui-font);letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:0 0 10px}
.rp-quote{margin:0 0 10px;padding:2px 0 2px 12px;border-left:2px solid var(--accent);font-family:var(--read-font);font-style:italic;color:var(--muted)}
.rp-actions{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0 0 -10px}
.rp-meta{font-size:12px;color:var(--muted);margin-top:8px}
.rp-empty{color:var(--muted);margin:0 0 14px}
.rp-soon{margin:0 0 14px;padding:14px 16px;border:1px dashed var(--rule);border-radius:12px;color:var(--muted)}
.rp-soon b{display:block;color:var(--ink);margin-bottom:4px}
.rp-note{display:block;padding:4px 0 4px 12px;border-left:3px solid var(--hl);margin-bottom:18px}
.rp-note .jump{all:unset;cursor:pointer;display:block}
.rp-note .sec{display:block;font:600 11px/1 var(--ui-font);letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin-bottom:6px}
.rp-note .q{display:block;font-family:var(--read-font);font-size:15px}
.rp-note .n{display:block;margin-top:6px;font-size:14px;color:var(--muted);white-space:pre-wrap}
.rp-note textarea{display:block;width:100%;min-height:72px;margin-top:8px;resize:vertical;border:1px solid var(--rule);border-radius:8px;background:var(--bg);color:var(--ink);padding:8px 10px;font:inherit;font-size:16px;box-sizing:border-box}
.rp-note .rp-actions{margin-top:2px}
.rp-chart{margin-bottom:22px}
.rp-chart h4{margin:0 0 8px;font-size:15px}
.kit-chart{display:block;width:100%;height:auto;color:var(--ink)}
.kit-chart text{fill:currentColor;font:11px var(--ui-font)}
.kit-chart .grid{stroke:var(--rule)}
.kit-chart .axis{fill:var(--muted)}
.kit-chart-empty{margin:0;color:var(--muted);font:14px/1.45 var(--ui-font)}
`;
// Highlighters: the hues and their strength on every page colour live in lib/palette.ts.
const isColor = (id) => HL_COLORS.some((x) => x.id === canonColor(id));
export const colorName = (id) => (HL_COLORS.find((x) => x.id === canonColor(id)) || { name: id }).name;
// Plain values, not variables: ::highlight() does not read custom properties in every browser.
export const PALETTE_CSS = Object.keys(HL_PAGES)
  .flatMap((t) => HL_COLORS.map(({ id }) => `[data-theme="${t}"] ::highlight(kit-${id}){background-color:${hlTone(t, id).fill}}`)).join("\n");

// ── Charts ────────────────────────────────────────────────────────────
export function tableData(table) {
  const rows = [...table.rows].map((r) => [...r.cells].map((c) => c.textContent.trim()));
  const head = rows[0] || [], body = rows.slice(1);
  // Numbers as tables print them: 1,234 · 12% · $3.5 · −4 (a typographic minus) and 10–20 (reads as 10).
  const num = (s) => parseFloat((s || "").replace(/[‒–−]/g, "-").replace(/[^\d.-]/g, ""));
  const series = head.slice(1)
    .map((name, i) => ({ name, values: body.map((r) => num(r[i + 1])) }))
    .filter((s) => s.values.length && s.values.every((v) => Number.isFinite(v)));
  const fig = table.closest("figure");
  const cap = fig?.querySelector("figcaption span")?.textContent || fig?.querySelector("figcaption")?.textContent?.trim() || table.caption?.textContent?.trim() || "Table";
  return { title: cap, labels: body.map((r) => r[0]), series };
}
export function barChart(d, { width = 380, height = 240 } = {}) {
  if (!d.series.length || !d.labels.length) return `<p class="kit-chart-empty">No numbers to chart in this table.</p>`;
  // Six colours (defined for every page colour), then the same six again as outlines.
  const barStyle = (si) => { const c = `var(--chart-${(si % 6) + 1})`; return si < 6 ? `fill:${c}` : `fill:${c};fill-opacity:.3;stroke:${c};stroke-width:1.5`; };
  // The legend wraps onto more lines when it's wider than the chart, and the chart grows to fit.
  let lx = 30, ly = 0, legend = "";
  d.series.forEach((s, si) => {
    const w = 26 + s.name.length * 6.6;
    if (lx > 30 && lx + w - 11 > width - 6) { lx = 30; ly += 16; }
    legend += `<rect x="${lx}" y="${8 + ly}" width="10" height="10" rx="2" style="${barStyle(si)}"/><text x="${lx + 15}" y="${17 + ly}">${esc(s.name)}</text>`;
    lx += w;
  });
  height += ly;
  const padL = 30, padR = 6, padT = 34 + ly, padB = 40;
  // The scale runs in round tens from 0 to the highest value, down to the lowest when there are
  // negative values: those bars hang below the zero line.
  const all = d.series.flatMap((s) => s.values);
  let top = Math.ceil(Math.max(0, ...all) / 10) * 10;
  const bottom = -Math.ceil(-Math.min(0, ...all) / 10) * 10;
  if (top === bottom) top = 10;
  const ticks = !bottom ? [0, top / 2, top] : !top ? [bottom, bottom / 2, 0] : [bottom, 0, top];
  const plotH = height - padT - padB;
  const gw = (width - padL - padR) / d.labels.length;
  const bw = Math.min(18, (gw - Math.min(14, gw * 0.3)) / d.series.length);
  const y = (v) => padT + (1 - (v - bottom) / (top - bottom)) * plotH, y0 = y(0);
  let g = "";
  ticks.forEach((t) => {
    g += `<line class="grid" x1="${padL}" x2="${width - padR}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${padL - 6}" y="${y(t) + 4}" text-anchor="end">${t}</text>`;
  });
  d.labels.forEach((label, gi) => {
    const x0 = padL + gi * gw + (gw - bw * d.series.length) / 2;
    d.series.forEach((s, si) => {
      const v = s.values[gi], yv = y(v);
      g += `<rect x="${x0 + si * bw}" y="${Math.min(yv, y0)}" width="${Math.max(0.5, bw - 2)}" height="${Math.max(0.5, Math.abs(y0 - yv))}" rx="2" style="${barStyle(si)}"><title>${esc(label)} · ${esc(s.name)}: ${v}</title></rect>`;
    });
    const parts = label.length > 12 ? label.split(" ") : [label];
    g += `<text x="${padL + gi * gw + gw / 2}" y="${height - padB + 16}" text-anchor="middle">${parts.map((p, i) => `<tspan x="${padL + gi * gw + gw / 2}" dy="${i ? 13 : 0}">${esc(p)}</tspan>`).join("")}</text>`;
  });
  const summary = d.labels.map((l, i) => `${l}: ${d.series.map((s) => `${s.name} ${s.values[i]}`).join(", ")}`).join("; ");
  return `<svg class="kit-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Bar chart. ${esc(summary)}">${legend}${g}</svg>`;
}

// ── Narration ─────────────────────────────────────────────────────────
// What's read: paragraphs, h2–h4 headings, list items and quotes, each piece of text once. When one
// holds others (li > p, blockquote > p) the inner ones are read, unless the outer one also has words
// of its own beside them (a list item with a sub-list): then it's read whole and the inner ones are
// skipped. A quote's <cite> line isn't read. Pull quotes, tables and figures are skipped.
const READ = "p, h2, h3, h4, li, blockquote";
export function readingBlocks(root) {
  const doc = root.ownerDocument;
  const own = (b) => {
    const w = doc.createTreeWalker(b, NodeFilter.SHOW_TEXT);
    for (let t; (t = w.nextNode());) if (/\S/.test(t.data) && t.parentElement.closest(READ + ", cite") === b) return true;
    return false;
  };
  const out = [];
  (function walk(node) {
    for (const b of node.children) {
      if (b.matches(".pullquote, table, figure")) continue;
      if (!b.matches(READ)) walk(b);
      else if (!b.textContent.trim()) continue;
      else if (b.querySelector(READ) && !own(b)) walk(b);
      else out.push(b);
    }
  })(root);
  return out;
}
// A block's text in pieces of a sentence or a few (about 200 characters at most) for the speech
// engine: long utterances can stop partway. Each piece is [start, end) in the block's text, so word
// positions map straight back to it. An over-long sentence is cut at a comma, semicolon, colon or
// dash, else at a space.
const PIECE = 200;
/** Where each sentence of the text ends. */
function sentenceEnds(text, lang) {
  try { return [...new Intl.Segmenter(lang || undefined, { granularity: "sentence" }).segment(text)].map((s) => s.index + s.segment.length); }
  catch { return [...text.matchAll(/[.!?…]+["'”’)\]]*\s+/g)].map((m) => m.index + m[0].length).concat(text.length); }
}
export function pieces(text, lang) {
  const ends = sentenceEnds(text, lang);
  const out = [];
  const add = (a, b) => { while (a < b && /\s/.test(text[a])) a++; if (/\S/.test(text.slice(a, b))) out.push([a, b]); };
  const cut = (a) => {
    const w = text.slice(a, a + PIECE);
    let k = Math.max(w.lastIndexOf(", "), w.lastIndexOf("; "), w.lastIndexOf(": "), w.lastIndexOf(" — "), w.lastIndexOf(" – "));
    if (k < PIECE / 3) k = w.lastIndexOf(" ");
    return k > 0 ? a + k + 1 : a + PIECE;
  };
  let s = 0, last = 0; // the piece being built starts at s; last = the end of its last whole sentence
  for (const e of ends) {
    if (e - s > PIECE && last > s) { add(s, last); s = last; }
    while (e - s > PIECE) { const c = cut(s); add(s, c); s = c; }
    last = e;
  }
  if (last > s) add(s, last);
  return out.length ? out : [[0, text.length]];
}
// macOS novelty voices (Albert, Bad News, …) come after every other voice on the device.
const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|pipe organ|superstar|trinoids|whisper|wobble|zarvox)\b/i;
// life: { later, cancel, toast, win } from create(), so every timer is cleared on destroy.
function makeNarrator(root, api, onState, life) {
  const { later, cancel, toast, win } = life;
  const blocks = readingBlocks(root);
  const counts = blocks.map((b) => countWords(b.textContent));
  const synth = win.speechSynthesis;
  let i = 0, piece = 0, playing = false, started = false, rate = 1, token = 0, timer = null, live = null;
  let mode = synth && typeof SpeechSynthesisUtterance !== "undefined" ? "speech" : "sim";

  // The article's language (the page's lang attribute, or an article's own), e.g. "en".
  const lang = () => root.closest("[lang]")?.lang || win.navigator.language || "en";
  // A voice for that language that runs on this device. Network voices (such as Chrome's "Google US
  // English") often send no word positions, so the word highlight stops, and long text can cut off:
  // they're used only when the device has no voice for the language. Then the better-sounding ones,
  // your region's, the system default.
  const voice = () => {
    const want = lang().toLowerCase(), base = want.split("-")[0];
    const near = want.includes("-") ? want : String(win.navigator.language || "").toLowerCase();
    const tag = (v) => String(v.lang || "").replace(/_/g, "-").toLowerCase();
    const score = (v) => (v.localService ? 0 : 100) + (NOVELTY.test(v.name) ? 50 : 0) + (/natural|premium|enhanced|neural/i.test(v.name) ? 0 : 8)
      + (tag(v) === near ? 0 : 4) + (v.default ? 0 : 2) + (/samantha|daniel|karen|moira|serena/i.test(v.name) ? 0 : 1);
    return synth.getVoices().filter((v) => tag(v).split("-")[0] === base).sort((a, b) => score(a) - score(b))[0] || null;
  };
  const minutesLeft = () => { let w = 0; for (let k = i; k < blocks.length; k++) w += counts[k]; return Math.max(1, Math.round(w / (165 * rate))); };
  const state = () => ({ playing, active: started, index: i, total: blocks.length, minutesLeft: minutesLeft(), rate, mode });
  const emit = () => onState && onState(state());
  const mark = () => blocks.forEach((b, k) => b.classList.toggle("kit-reading", started && k === i));
  const clearWord = () => supportsHL() && CSS.highlights.delete("kit-word");
  const showWord = (b, at, len) => {
    if (!supportsHL()) return;
    const base = api.offsetOf(b, 0);
    const r = api.rangeAt(base + at, base + at + len);
    if (r) CSS.highlights.set("kit-word", new Highlight(r));
  };
  function keepInView(b) {
    const r = b.getBoundingClientRect();
    if (r.top < 90 || r.bottom > win.innerHeight - 150) win.scrollTo({ top: win.scrollY + r.top - win.innerHeight * 0.3, behavior: "smooth" });
  }
  // Reads block i from its piece number `piece`, so pausing and playing again carries on from the same sentence.
  function speakCurrent() {
    const my = ++token;
    cancel(timer);
    clearWord();
    if (synth) synth.cancel();
    if (i >= blocks.length) { playing = false; started = false; i = 0; piece = 0; mark(); emit(); toast("Finished listening"); return; }
    mark(); keepInView(blocks[i]); emit();
    const b = blocks[i], text = b.textContent, ps = pieces(text, lang());
    if (piece >= ps.length) piece = 0;
    const nextBlock = () => { piece = 0; i++; speakCurrent(); };
    if (mode === "speech") {
      const v = voice();
      let began = false;
      // One piece per utterance; the next starts when it ends. Word positions count from the piece's start.
      const say = () => {
        const [s, e] = ps[piece], u = new SpeechSynthesisUtterance(text.slice(s, e));
        live = u; // held on to: some browsers drop an utterance nothing refers to, and its end event with it
        if (v) u.voice = v; else u.lang = lang();
        u.rate = rate;
        u.onstart = () => { began = true; };
        u.onboundary = (ev) => {
          if (my !== token || (ev.name && ev.name !== "word")) return;
          const at = s + ev.charIndex;
          showWord(b, at, ev.charLength || ((text.slice(at, e).match(/^\S+/) || [""])[0].length));
        };
        u.onend = () => { if (my !== token || !playing) return; if (++piece < ps.length) say(); else nextBlock(); };
        u.onerror = (ev) => {
          if (my !== token || ev.error === "interrupted" || ev.error === "canceled") return;
          mode = "sim"; speakCurrent();
        };
        synth.speak(u);
      };
      say();
      // No voice started (common in embedded browsers): fall back to a silent read-along.
      timer = later(() => { if (my === token && playing && !began) { mode = "sim"; speakCurrent(); } }, 2500);
    } else {
      const ws = [...text.matchAll(/\S+/g)].filter((m) => m.index >= ps[piece][0]);
      const per = 60000 / (190 * rate);
      let w = 0;
      (function step() {
        if (my !== token) return;
        if (w < ws.length) {
          const m = ws[w++];
          while (piece < ps.length - 1 && m.index >= ps[piece][1]) piece++;
          showWord(b, m.index, m[0].length);
          timer = later(step, per);
        } else if (playing) nextBlock();
      })();
    }
  }
  const go = (k) => { i = k; piece = 0; };
  const n = {
    blocks,
    play() { if (!blocks.length) return; playing = true; started = true; speakCurrent(); },
    pause() { playing = false; token++; cancel(timer); if (synth) synth.cancel(); emit(); },
    toggle() { playing ? n.pause() : n.play(); },
    stop() { n.pause(); started = false; go(0); clearWord(); mark(); emit(); },
    next() { go(Math.min(blocks.length - 1, i + 1)); playing ? speakCurrent() : (mark(), emit()); },
    prev() { go(Math.max(0, i - 1)); playing ? speakCurrent() : (mark(), emit()); },
    playFrom(k) { go(clamp(k, 0, blocks.length - 1)); n.play(); },
    setRate(r) { rate = r; if (playing) speakCurrent(); else emit(); },
    cycleRate() { const rates = [0.8, 1, 1.25, 1.5, 2]; n.setRate(rates[(rates.indexOf(rate) + 1) % rates.length]); },
    // The block holding a node (blocks never overlap), else the first block after it.
    indexAt(node) {
      const k = blocks.findIndex((b) => b.contains(node));
      if (k >= 0) return k;
      const next = blocks.findIndex((b) => node.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      return next >= 0 ? next : Math.max(0, blocks.length - 1);
    },
    state,
    // Silences and forgets everything (the engine is going away). Speaks nothing.
    destroy() {
      const wasOn = playing || started;
      playing = false; started = false; token++; cancel(timer); live = null;
      if (synth && wasOn) synth.cancel();
      if (synth && setVoices) synth.onvoiceschanged = null;
      blocks.forEach((b) => b.classList.remove("kit-reading"));
      clearWord();
    },
  };
  // Asking for the voices once makes some browsers start loading them.
  let setVoices = false;
  if (synth && synth.getVoices().length === 0 && "onvoiceschanged" in synth && !synth.onvoiceschanged) { synth.onvoiceschanged = () => {}; setVoices = true; }
  return n;
}

// ── The sentence around some words (for their meaning) ───────────────
const SENTENCE = 400;
const TITLE_END = /(?:^|[^\p{L}])(?:Mr|Mrs|Ms|Dr|St)\.$/u;
// Moves a cut at i to a gap between words close by, in direction dir and never past stop.
function toGap(text, i, dir, stop) {
  for (let k = i, n = 0; n <= 30; k += dir, n++) {
    if (k <= 0 || k >= text.length || /\s/.test(text[k - 1]) || /\s/.test(text[k])) return k;
    if (k === stop) break;
  }
  return i;
}
/** The sentence (or sentences) holding [s, e), as [start, end). A very long one is cut around those words. */
function sentenceAround(text, s, e, lang) {
  let from = 0, to = text.length;
  for (const end of sentenceEnds(text, lang)) {
    if (TITLE_END.test(text.slice(0, end).trimEnd().slice(-5))) continue; // "Mr. " doesn't end a sentence
    if (end <= s) from = end;
    else if (end >= e) { to = end; break; }
  }
  if (to - from > SENTENCE) {
    const side = Math.max(0, (SENTENCE - (e - s)) >> 1);
    if (s - from > side) from = toGap(text, Math.min(s - side, Math.max(from, to - SENTENCE)), 1, s);
    if (to - from > SENTENCE) to = toGap(text, Math.max(e, from + SENTENCE), -1, e);
  }
  return [from, to];
}

// ── The reader: highlights, notes, toolbar, progress ─────────────────
const HL_NAMES = ["note", "meaning", "active", "flash", "word", "innotes", "find", "find-now", ...HL_COLORS.map((c) => c.id)].map((n) => "kit-" + n);

export function create(opts) {
  const root = opts.root;
  const doc = root.ownerDocument, win = doc.defaultView || window, html = doc.documentElement;
  const hasHL = supportsHL();

  // ── Lifetime: everything added to the page is recorded here and undone by destroy() ──
  let dead = false;
  const offs = [];
  const on = (target, type, fn, o) => { target.addEventListener(type, fn, o); offs.push(() => target.removeEventListener(type, fn, o)); };
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); if (!dead) fn(); }, ms); timers.add(t); return t; };
  const cancel = (t) => { if (t) { clearTimeout(t); timers.delete(t); } };
  const frames = new Set();
  const raf = win.requestAnimationFrame ? win.requestAnimationFrame.bind(win) : (f) => setTimeout(f, 16);
  const caf = win.cancelAnimationFrame ? win.cancelAnimationFrame.bind(win) : clearTimeout;
  const frame = (fn) => { const id = raf(() => { frames.delete(id); if (!dead) fn(); }); frames.add(id); return id; };
  const style = doc.createElement("style");
  style.dataset.kit = "reader";
  style.textContent = BASE_CSS + PALETTE_CSS;
  doc.head.prepend(style);

  // ── Toast ──
  let toastEl = null, toastTimer = 0, warnUntil = 0;
  /** `action` ({ label, run }) adds one button, e.g. Undo, and keeps the message up longer. */
  function toast(msg, warn, action) {
    if (dead) return;
    // A save warning stays readable: a plain message right after it is dropped.
    const now = Date.now();
    if (!warn && now < warnUntil) return;
    if (!toastEl) { toastEl = el(doc, '<div class="kit-toast" role="status" aria-live="polite"></div>'); doc.body.append(toastEl); }
    toastEl.textContent = msg;
    if (action) {
      const b = el(doc, `<button type="button">${esc(action.label)}</button>`);
      b.addEventListener("click", () => { toastEl.classList.remove("is-on"); toastEl.textContent = ""; action.run(); });
      toastEl.append(b);
    }
    toastEl.classList.add("is-on");
    cancel(toastTimer);
    const ms = action ? 7000 : warn ? 4000 : 2200;
    if (warn) warnUntil = now + ms;
    toastTimer = later(() => { if (!toastEl) return; toastEl.classList.remove("is-on"); toastEl.querySelector("button")?.remove(); }, ms);
  }

  let chosen = validColors(opts.settings && opts.settings.colors);
  const api = { root, highlights: [], words: [], icon, toast, progress: 0 };

  // Text offsets inside the article (what Range.toString / textContent give). They come from an
  // index of the article's text nodes, built once and again only when its text changes, so drawing
  // many highlights on a long book doesn't re-read the whole text for each one.
  let index = null;
  const watch = typeof MutationObserver === "function" ? new MutationObserver(() => { index = null; }) : null;
  if (watch) watch.observe(root, { childList: true, characterData: true, subtree: true });
  function textIndex() {
    if (!watch || watch.takeRecords().length) index = null; // changes not reported yet count too
    if (index) return index;
    const nodes = [], starts = [], ends = [], at = new Map(), parts = [];
    const w = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let pos = 0;
    for (let n; (n = w.nextNode());) { at.set(n, nodes.length); nodes.push(n); starts.push(pos); parts.push(n.data); pos += n.data.length; ends.push(pos); }
    return (index = { nodes, starts, ends, at, text: parts.join(""), heads: null });
  }
  // The first text node at or after the point between nodes (el, k), or null at the very end.
  function textFrom(node, k) {
    let n = node.childNodes[k];
    if (n && n.nodeType === 3) return n;
    if (!n) { n = node; while (n.lastChild) n = n.lastChild; } // after node's last child: after all of it
    const w = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    w.currentNode = n;
    return w.nextNode();
  }
  api.offsetOf = (container, offset) => {
    const x = textIndex(), k = offset >>> 0; // offsets are whole numbers to the DOM, negative ones too large
    if (x.at.has(container)) return k <= container.data.length ? x.starts[x.at.get(container)] + k : -1;
    if (container.nodeType === 1 && root.contains(container)) {
      if (k > container.childNodes.length) return -1;
      const t = textFrom(container, k);
      return t ? x.starts[x.at.get(t)] : x.text.length;
    }
    // Anything else (outside the article, inside a comment): measured directly.
    const r = doc.createRange();
    r.setStart(root, 0);
    try { r.setEnd(container, offset); } catch { return -1; }
    return r.toString().length;
  };
  api.rangeAt = (start, end) => {
    const { nodes, starts, ends } = textIndex();
    const i = firstWhere(0, nodes.length, (k) => ends[k] > start); // the text node the start falls in
    if (i === nodes.length) return null;
    const r = doc.createRange();
    r.setStart(nodes[i], start - starts[i]);
    const j = firstWhere(i, nodes.length, (k) => ends[k] >= end);
    if (j === nodes.length) return null;
    r.setEnd(nodes[j], end - starts[j]);
    return r;
  };
  api.text = () => textIndex().text;
  // Find a saved passage again: its offsets first, then the text with the best-matching context.
  function locate(a) {
    const text = textIndex().text;
    if (text.slice(a.start, a.end) === a.text) return [a.start, a.end];
    if (!a.text) return null;
    const prefix = a.prefix || "", suffix = a.suffix || "";
    let best = -1, bestScore = -1, i = text.indexOf(a.text);
    while (i !== -1) {
      let score = 0;
      const pre = text.slice(Math.max(0, i - prefix.length), i), suf = text.slice(i + a.text.length, i + a.text.length + suffix.length);
      for (let k = 1; k <= Math.min(pre.length, prefix.length) && pre[pre.length - k] === prefix[prefix.length - k]; k++) score++;
      for (let k = 0; k < Math.min(suf.length, suffix.length) && suf[k] === suffix[k]; k++) score++;
      if (score > bestScore) { best = i; bestScore = score; }
      i = text.indexOf(a.text, i + 1);
    }
    return best >= 0 ? [best, best + a.text.length] : null;
  }
  api.rangeOf = (h) => { const p = locate(h); h._pos = p; return p ? api.rangeAt(p[0], p[1]) : null; };
  // The last h2 at or before the offset (section starts are listed once per index).
  api.sectionAt = (offset) => {
    const x = textIndex();
    const hs = x.heads || (x.heads = [...root.querySelectorAll("h2")].map((h) => [api.offsetOf(h, 0), h.textContent.trim()]));
    const k = firstWhere(0, hs.length, (i) => !(hs[i][0] <= offset));
    return k ? hs[k - 1][1] : "Introduction";
  };

  let marked = new Set();
  function paint() {
    if (!hasHL || dead) return;
    const groups = { note: [], innotes: [] };
    HL_COLORS.forEach(({ id }) => { groups[id] = []; });
    for (const h of api.highlights) {
      const r = api.rangeOf(h);
      if (!r) continue;
      groups[isColor(h.color) ? canonColor(h.color) : "yellow"].push(r);
      if (h.note) groups.note.push(r.cloneRange());
      if (marked.has(h.id)) groups.innotes.push(r.cloneRange());
    }
    for (const [c, rs] of Object.entries(groups)) CSS.highlights.set("kit-" + c, new Highlight(...rs));
    paintWords();
  }
  function paintWords() {
    if (hasHL && !dead) CSS.highlights.set("kit-meaning", new Highlight(...api.words.map(api.rangeOf).filter(Boolean)));
  }
  api.paint = paint;
  /** Highlights quoted in a note (the "In notes" marker). */
  api.setMarked = (ids) => {
    const next = new Set(ids || []);
    if (next.size === marked.size && [...next].every((x) => marked.has(x))) return;
    marked = next;
    paint();
  };
  api.isMarked = (id) => marked.has(id);

  // Every change is one operation (add, update or remove a highlight by id). It's shown at once and
  // handed to onHighlightsChange to be saved. Until the store sends the list back with that change
  // in it (setHighlights), the operation is kept and replayed over whatever list arrives, so a
  // slower save, or a list from another tab, never makes a new highlight blink out.
  let pending = [];
  const applyOp = (list, op) =>
    op.add ? [...list.filter((h) => h.id !== op.add.id), { ...op.add }]
    : op.remove ? list.filter((h) => h.id !== op.id)
    : list.map((h) => (h.id === op.id ? { ...h, ...op.patch } : h));
  const plain = ({ _pos, ...h }) => h;
  const listOut = () => api.highlights.map(plain);
  const emitChange = () => { if (!dead && opts.onChange) opts.onChange(listOut()); };
  function adopt(list) {
    api.highlights = list;
    paint(); // finds each passage again (h._pos), so the list can be kept in reading order
    if (!hasHL) list.forEach((h) => { h._pos = locate(h); }); // (no painting here, but tapping and recolouring need them)
    list.sort((a, b) => (a._pos ? a._pos[0] : a.start) - (b._pos ? b._pos[0] : b.start));
  }
  function commit(op) {
    pending.push(op);
    const before = api.get(op.id);
    adopt(applyOp(api.highlights, op));
    const after = api.get(op.id);
    const type = op.add ? "add" : op.remove ? "remove" : "update";
    const highlight = type === "remove" ? { ...plain(before || { id: op.id }), deleted: true, updatedAt: op.at } : after && plain(after);
    if (highlight && opts.onHighlightsChange) opts.onHighlightsChange(listOut(), { type, highlight });
    emitChange();
  }
  // Is a pending operation already in the list the store sent?
  function confirmed(op, list) {
    const cur = list.find((h) => h.id === op.id);
    if (op.remove) return !cur;
    if (!cur) return op.add ? false : !pending.some((p) => p.add && p.id === op.id); // updated, then deleted elsewhere: drop it
    return (+cur.updatedAt || 0) >= op.at;
  }
  /** The saved list changed (this tab's save came back, or another tab or device): show it. */
  api.setHighlights = (list) => {
    if (dead) return;
    const incoming = (Array.isArray(list) ? list : []).filter((h) => h && !h.deleted).map((h) => ({ ...h }));
    pending = pending.filter((op) => !confirmed(op, incoming));
    adopt(pending.reduce(applyOp, incoming));
    emitChange();
  };
  api.refresh = () => { paint(); emitChange(); };

  // Saved words are highlights with a meaning (h.lookup), kept in their own list so highlight counts,
  // map marks and exports leave them out. A word removed or put back here stays that way on screen
  // until the store's list says the same; only its latest change counts.
  let wordOps = [];
  function adoptWords(list) {
    api.words = list;
    list.forEach((w) => { w._pos = locate(w); }); // tapping needs these even when nothing can be drawn
    paintWords();
  }
  function commitWord(op, word) {
    wordOps = [...wordOps.filter((o) => o.id !== op.id), op];
    adoptWords(applyOp(api.words, op));
    if (opts.onWordsChange) opts.onWordsChange({ type: op.add ? "add" : "remove", highlight: word });
  }
  function removeWord(w) {
    const at = Date.now();
    commitWord({ id: w.id, remove: true, at }, { ...w, deleted: true, updatedAt: at });
  }
  function putBackWord(w) {
    const at = Date.now(), word = { ...w, deleted: false, updatedAt: at };
    commitWord({ id: w.id, add: word, at }, word);
  }
  /** The saved words changed (here, or in another tab or device): show them. */
  api.setWords = (list) => {
    if (dead) return;
    const incoming = (Array.isArray(list) ? list : []).filter((w) => w && !w.deleted).map((w) => ({ ...w }));
    wordOps = wordOps.filter((op) => !confirmed(op, incoming));
    adoptWords(wordOps.reduce(applyOp, incoming));
  };

  function anchorAt(s, e) {
    const text = textIndex().text;
    return { start: s, end: e, text: text.slice(s, e), prefix: text.slice(Math.max(0, s - 32), s), suffix: text.slice(e, e + 32), section: api.sectionAt(s) };
  }
  function anchorFrom(range) {
    const r = range.cloneRange();
    if (!root.contains(r.startContainer)) r.setStart(root, 0);
    if (!root.contains(r.endContainer)) r.setEnd(root, root.childNodes.length);
    let s = api.offsetOf(r.startContainer, r.startOffset), e = api.offsetOf(r.endContainer, r.endOffset);
    const text = textIndex().text;
    while (s < e && /\s/.test(text[s])) s++;
    while (e > s && /\s/.test(text[e - 1])) e--;
    if (s < 0 || e <= s) return null;
    return anchorAt(s, e);
  }
  api.anchorFrom = anchorFrom;
  // For meanings only: "candid," and “candid” are the same word, so punctuation at the ends is left out.
  const EDGE = /[\s\p{Ps}\p{Pe}\p{Pi}\p{Pf}"'`.,;:!?…–—¿¡、。，！？]/u;
  function withoutEdges(a) {
    let i = 0, j = a.text.length;
    while (i < j && EDGE.test(a.text[i])) i++;
    while (j > i && EDGE.test(a.text[j - 1])) j--;
    return i === j || j - i === a.text.length ? a : anchorAt(a.start + i, a.start + j);
  }
  const TEXT_BLOCKS = "p, div, h1, h2, h3, h4, h5, h6, li, blockquote, td, th, dt, dd, figcaption, caption, pre";
  const blockOf = (node) => { const b = node.parentElement?.closest(TEXT_BLOCKS); return b && root.contains(b) ? b : root; };
  // Two pieces of text that sit on separate lines: in different paragraphs, or with a <br> between them.
  function lineBetween(a, b) {
    if (blockOf(a) !== blockOf(b)) return true;
    const r = doc.createRange();
    r.setStartAfter(a); r.setEndBefore(b);
    return !!r.cloneContents().querySelector("br");
  }
  /** The text of [from, to) with a space where a new line starts, and `at` to find an offset of the article in it. */
  function spaced(from, to) {
    const { nodes, starts, ends, text } = textIndex(), added = [];
    let out = "";
    for (let k = firstWhere(0, nodes.length, (i) => ends[i] > from); k < nodes.length && starts[k] < to; k++) {
      if (out && lineBetween(nodes[k - 1], nodes[k])) { added.push(starts[k]); out += " "; }
      out += text.slice(Math.max(from, starts[k]), Math.min(to, ends[k]));
    }
    return { text: out, at: (o) => o - from + added.filter((x) => x <= o).length };
  }
  /** The sentence and paragraph holding [start, end), on one line each. */
  function sentenceAt(start, end) {
    const { nodes, ends, text } = textIndex();
    const oneLine = (s) => s.replace(/\s+/g, " ").trim();
    const first = firstWhere(0, nodes.length, (k) => ends[k] > start), last = firstWhere(first, nodes.length, (k) => ends[k] >= end);
    const block = blockOf(nodes[first]);
    // Across paragraphs: just the selection.
    if (blockOf(nodes[last]) !== block) {
      const own = oneLine(spaced(start, end).text);
      return { sentence: own, paragraph: own };
    }
    // Its own text only: a list or paragraph nested inside it, before or after the words, is left out.
    let from = api.offsetOf(block, 0), to = from + block.textContent.length;
    for (const b of block.querySelectorAll(TEXT_BLOCKS)) {
      const a = api.offsetOf(b, 0), z = a + b.textContent.length;
      if (z <= start) from = Math.max(from, z);
      else if (a >= end) { to = Math.min(to, a); break; }
    }
    // Text in no paragraph at all: the words just around the selection.
    const reach = block === root ? 200 : 1500;
    if (start - from > reach) from = toGap(text, start - reach, 1, start);
    if (to - end > reach) to = toGap(text, end + reach, -1, end);
    const own = spaced(from, to), near = own.text.replace(/\s/g, " "); // a line break in a PDF isn't the end of a sentence
    const [a, z] = sentenceAround(near, own.at(start), own.at(end - 1) + 1, root.closest("[lang]")?.lang);
    return { sentence: oneLine(near.slice(a, z)), paragraph: oneLine(near) };
  }
  api.add = (anchor, patch = {}) => {
    const now = Date.now();
    const h = { id: uid(), docId: opts.docId || "", color: chosen[0] || "yellow", note: "", created: now, ...anchor, ...patch, updatedAt: now, deleted: false };
    commit({ add: h, id: h.id, at: now }); return api.get(h.id) || h;
  };
  api.update = (id, patch) => { const now = Date.now(); commit({ id, patch: { ...(patch || {}), updatedAt: now }, at: now }); return api.get(id); };
  api.remove = (id) => commit({ id, remove: true, at: Date.now() });
  /** Puts a removed highlight back as it was (same id, colour and note). */
  api.putBack = (h) => { if (dead || api.get(h.id)) return; const now = Date.now(); commit({ add: { ...h, updatedAt: now, deleted: false }, id: h.id, at: now }); };
  api.get = (id) => api.highlights.find((h) => h.id === id);
  api.rectOf = (id) => { const h = api.get(id); const r = h && api.rangeOf(h); if (!r) return null; const b = (r.getClientRects && r.getClientRects()[0]) || r.getBoundingClientRect(); return { top: b.top + win.scrollY, left: b.left + win.scrollX, bottom: b.bottom + win.scrollY, height: b.height }; };
  api.flash = (h) => {
    if (!hasHL) return;
    const r = api.rangeOf(h); if (!r) return;
    CSS.highlights.set("kit-flash", new Highlight(r));
    later(() => CSS.highlights.delete("kit-flash"), 1300);
  };
  /** Scroll to a highlight or a saved word and flash it. False if its place can't be found. */
  api.scrollTo = (id) => {
    const h = api.get(id) || api.words.find((w) => w.id === id); const r = h && api.rangeOf(h); if (!r) return false;
    const b = r.getBoundingClientRect();
    win.scrollTo({ top: win.scrollY + b.top - win.innerHeight * 0.32, behavior: "smooth" });
    later(() => api.flash(h), 350);
    return true;
  };

  /** Scroll to a passage by its text offsets and flash it (search results, links to a passage). */
  api.revealRange = (start, end) => {
    const r = api.rangeAt(start, end); if (!r) return false;
    const b = r.getBoundingClientRect();
    win.scrollTo({ top: win.scrollY + b.top - win.innerHeight * 0.32, behavior: "smooth" });
    if (hasHL) later(() => { const fr = api.rangeAt(start, end); if (!fr) return; CSS.highlights.set("kit-flash", new Highlight(fr)); later(() => CSS.highlights.delete("kit-flash"), 1300); }, 350);
    return true;
  };
  /** Search matches in the article ([start, end] pairs) and the current one, drawn as their own highlights. */
  api.setFinds = (list, current = -1) => {
    if (!hasHL || dead) return;
    const rs = (list || []).map(([a, b]) => api.rangeAt(a, b)).filter(Boolean);
    if (rs.length) CSS.highlights.set("kit-find", new Highlight(...rs)); else CSS.highlights.delete("kit-find");
    const cur = list && list[current] && api.rangeAt(list[current][0], list[current][1]);
    if (cur) { const h = new Highlight(cur); h.priority = 1; CSS.highlights.set("kit-find-now", h); } else CSS.highlights.delete("kit-find-now");
  };

  // Markdown export of every highlight and note, in reading order, under its section.
  api.markdown = (meta) => {
    const a = meta || opts.article || {};
    const lines = [`# ${a.title || "Article"}`, "", `${a.author || ""} · ${a.source || ""}`.replace(/^ · | · $/g, "").trim(), ""];
    if (a.goal) lines.push(`**Reading goal:** ${a.goal}`, "");
    let sec = "";
    for (const h of api.highlights) {
      if (h.section !== sec) { sec = h.section; lines.push(`## ${sec || "Introduction"}`, ""); }
      lines.push(`> ${h.text}`, "");
      if (h.note) lines.push(h.note, "");
    }
    return lines.join("\n");
  };

  // ── Selection toolbar ──
  const swatchHTML = () => chosen.map((c, i) => `<button class="kit-swatch" data-color="${c}" style="--sw:var(--sw-${c})" aria-label="Highlight ${colorName(c)}" title="${colorName(c)}${i === 0 ? " (H)" : ""}"></button>`).join("");
  const toolbar = el(doc, `<div class="kit-toolbar" role="toolbar" aria-label="Selection actions">
    <div class="kit-main">
      <button data-act="meaning" title="What does this mean?"${opts.onMeaning ? "" : " hidden"}>${icon("book")}<span class="kit-label">Meaning</span></button>
      <button data-act="highlight" title="Highlight (H)">${icon("highlight")}<span class="kit-label">Highlight</span></button>
      <button data-act="note" title="Add a note (N)">${icon("note")}<span class="kit-label">Note</span></button>
      <button data-act="more" title="More actions" aria-expanded="false" aria-controls="kit-extra">${icon("more")}<span class="kit-label">More</span></button>
    </div>
    <div class="kit-extra" id="kit-extra" role="group" aria-label="More actions" hidden>
      <div class="kit-colors"><span class="kit-label">Colours</span><span class="kit-swatches">${swatchHTML()}</span></div>
      <button data-act="ask" title="Ask AI (A)">${icon("sparkles")}<span class="kit-label">Ask AI</span></button>
      <button data-act="tonotepad" title="To notepad"${opts.onToNotepad ? "" : " hidden"}>${icon("notepad")}<span class="kit-label">To notepad</span></button>
      <button data-act="sendnote" title="Send to note…"${opts.onSendToNote ? "" : " hidden"}>${icon("sendnote")}<span class="kit-label">Send to note…</span></button>
      <button data-act="search" title="Search the web" aria-label="Search the web">${icon("search")}<span class="kit-label">Search</span></button>
      <button data-act="chart" title="Chart this table" aria-label="Chart this table" hidden>${icon("chart")}<span class="kit-label">Chart</span></button>
      <button data-act="listen" title="Listen from here" aria-label="Listen from here">${icon("headphones")}<span class="kit-label">Listen</span></button>
      <button data-act="copy" title="Copy with citation" aria-label="Copy with citation">${icon("copy")}<span class="kit-label">Copy</span></button>
    </div>
  </div>`);
  doc.body.append(toolbar);
  // Everything but the four main buttons sits under More, in the same toolbar.
  const moreBtn = toolbar.querySelector('[data-act="more"]'), extra = toolbar.querySelector(".kit-extra");
  function setMore(open) {
    if (!open && extra.contains(doc.activeElement)) moreBtn.focus(); // don't leave the keyboard on a hidden button
    extra.hidden = !open;
    moreBtn.setAttribute("aria-expanded", String(open));
  }
  // Pressing the toolbar must not clear the selection it acts on, with a mouse, a finger or a pen.
  // Stopping a touch's default also stops its click, so on touch screens a tap runs its button on
  // touchend instead (and a click that still follows is ignored).
  const keepSelection = (e) => { if (e.cancelable) e.preventDefault(); };
  on(toolbar, "pointerdown", keepSelection);
  on(toolbar, "mousedown", keepSelection);
  let tapFrom = null, tappedAt = 0;
  on(toolbar, "touchstart", (e) => { keepSelection(e); const t = e.touches[0]; tapFrom = t ? [t.clientX, t.clientY] : null; }, { passive: false });
  on(toolbar, "touchend", (e) => {
    const b = e.target.closest?.("button"), t = e.changedTouches[0];
    if (!b || !t || !tapFrom) return;
    if (e.cancelable) e.preventDefault();
    if (Math.hypot(t.clientX - tapFrom[0], t.clientY - tapFrom[1]) > 16) return; // slid away: not a tap
    tappedAt = Date.now();
    doAction(b.dataset.act, b.dataset.color);
  });
  // The pointer used last: with a finger or pen the toolbar comes up once the selection settles and
  // sits under it, since the phone's own copy menu sits above.
  let pointerDown = false, touchy = !!(win.matchMedia && win.matchMedia("(pointer: coarse)").matches);

  // The open note or highlight popover. Closing it never loses what was typed: tapping outside it,
  // Esc, selecting other text, opening another one or leaving the article keeps the note (a new
  // passage with a note becomes a highlight in the first colour). Only Cancel and Remove throw it away.
  let pop = null, keepDraft = null;
  function closePop(keep = true) {
    const k = keepDraft;
    keepDraft = null;
    if (pop) { pop.remove(); pop = null; }
    if (hasHL) CSS.highlights.delete("kit-active");
    if (keep && k) k();
  }
  api.closePopover = () => closePop();
  function place(node, rect, below) {
    node.style.visibility = "hidden";
    node.style.left = "0px"; node.style.top = "0px";
    const w = node.offsetWidth, h = node.offsetHeight, sy = win.scrollY, ih = win.innerHeight;
    let top = rect.top + sy - h - 10;
    // Under the selection on touch screens, clear of its handles (popovers always go under).
    if (below || touchy || rect.top - h - 10 < 64) top = rect.bottom + sy + (below || !touchy ? 12 : 28);
    if (!below) {
      // Keep the toolbar on screen: above instead when there's no room below, else at the nearest edge.
      if (top + h > sy + ih - 8 && rect.top - h - 10 >= 64) top = rect.top + sy - h - 10;
      top = clamp(top, sy + 8, sy + ih - h - 8);
    }
    const left = clamp(rect.left + win.scrollX + rect.width / 2 - w / 2, win.scrollX + 8, win.scrollX + html.clientWidth - w - 8);
    node.style.left = left + "px"; node.style.top = top + "px";
    node.style.visibility = "";
  }
  let selRange = null;
  function currentRange() {
    const sel = win.getSelection && win.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const r = sel.getRangeAt(0);
    if (!r.intersectsNode(root) || !r.toString().trim()) return null;
    if (toolbar.contains(r.commonAncestorContainer)) return null;
    return r;
  }
  const sameRange = (a, b) => !!a && !!b && a.startContainer === b.startContainer && a.startOffset === b.startOffset && a.endContainer === b.endContainer && a.endOffset === b.endOffset;
  function updateToolbar() {
    const r = currentRange();
    if (!r) { toolbar.classList.remove("is-open"); selRange = null; return; }
    // This runs again shortly after a selection is made: More closes only for a new one.
    if (!toolbar.classList.contains("is-open") || !sameRange(r, selRange)) setMore(false);
    selRange = r.cloneRange();
    const inTable = (r.startContainer.parentElement || r.startContainer).closest?.("table");
    toolbar.querySelector('[data-act="chart"]').hidden = !inTable;
    closePop();
    place(toolbar, r.getBoundingClientRect());
    toolbar.classList.add("is-open");
  }
  api.hideToolbar = () => toolbar.classList.remove("is-open");

  on(doc, "pointerdown", (e) => {
    touchy = e.pointerType === "touch" || e.pointerType === "pen";
    pointerDown = true;
    // A finger on the page may be the start of a scroll, so the meaning card waits to see if it was a tap.
    if (pop && !pop.contains(e.target) && !(touchy && pop.classList.contains("kit-meaning"))) closePop();
  });
  on(doc, "pointerup", (e) => {
    pointerDown = false;
    if (toolbar.contains(e.target)) return; // a press on the toolbar: its click (or touchend) runs it
    if (touchy && pop && !pop.contains(e.target)) closePop(); // a tap outside the meaning card (a scroll ends in a cancel)
    later(() => {
      if (currentRange()) { if (!touchy) updateToolbar(); return; }
      toolbar.classList.remove("is-open");
      if (e.target instanceof Element && root.contains(e.target) && !e.target.closest("button, a")) hitTest(e.clientX, e.clientY);
    }, 0);
  });
  // A scroll, a long-press that becomes a selection or a drag ends in a cancel, not a pointerup.
  const release = () => { pointerDown = false; };
  on(doc, "pointercancel", release);
  on(doc, "touchcancel", release);
  on(win, "blur", release);
  let selT = 0;
  on(doc, "selectionchange", () => {
    cancel(selT);
    // Touch selections (long-press, then dragging the handles) may end with no pointer event at all:
    // the toolbar comes up a moment after the selection stops changing. With a mouse, on release.
    selT = later(() => { if (touchy || !pointerDown) updateToolbar(); }, touchy ? 250 : 180);
  });
  on(win, "resize", () => {
    if (selRange && toolbar.classList.contains("is-open")) place(toolbar, selRange.getBoundingClientRect());
    opts.onLayout && opts.onLayout();
  });

  function doAction(act, color) {
    const r = selRange || currentRange();
    if (!r) return;
    if (act === "more") { setMore(extra.hidden); place(toolbar, r.getBoundingClientRect()); return; } // taller or shorter now
    if (act === "highlight") color = chosen[0];
    const anchor = anchorFrom(r);
    if (!anchor) return;
    const clear = () => { win.getSelection()?.removeAllRanges(); toolbar.classList.remove("is-open"); selRange = null; };
    // Same words again: change the colour instead of stacking a second highlight.
    const same = api.highlights.find((h) => h._pos && h._pos[0] === anchor.start && h._pos[1] === anchor.end);
    if (color) {
      clear();
      if (same) api.update(same.id, { color }); else api.add(anchor, { color });
      return;
    }
    // To notepad / Send to note…: the passage becomes a highlight first (if it isn't one), then goes to a note.
    if (act === "tonotepad" || act === "sendnote") {
      clear();
      const h = same || api.add(anchor);
      const fn = act === "tonotepad" ? opts.onToNotepad : opts.onSendToNote;
      if (fn) fn(plain(h));
      return;
    }
    if (act === "meaning") {
      clear();
      const a = withoutEdges(anchor);
      openMeaning(a, api.words.find((w) => w._pos && w._pos[0] === a.start && w._pos[1] === a.end));
      return;
    }
    if (act === "note") { const rect = r.getBoundingClientRect(); clear(); openNote(anchor, rect); }
    if (act === "ask") { clear(); opts.onAsk && opts.onAsk({ text: anchor.text, section: anchor.section, anchor }); }
    if (act === "search") { clear(); opts.onSearch && opts.onSearch({ text: anchor.text, anchor }); }
    if (act === "chart") { const t = (r.startContainer.parentElement || r.startContainer).closest("table"); clear(); if (t) opts.onChart && opts.onChart(tableData(t), t); }
    if (act === "listen") { const k = api.narrator.indexAt(r.startContainer); clear(); api.narrator.playFrom(k); }
    if (act === "copy") {
      const a = opts.article || {};
      const by = [a.author, a.title].filter(Boolean).join(", ");
      const p = win.navigator.clipboard?.writeText(`“${anchor.text}”${by ? `\n— ${by}` : ""}`);
      if (p) p.then(() => toast("Copied with citation"), () => toast("Copy blocked by the browser")); else toast("Copy blocked by the browser");
      clear();
    }
  }
  on(toolbar, "click", (e) => {
    const b = e.target.closest("button"); if (!b || Date.now() - tappedAt < 800) return; // a tap already ran it
    doAction(b.dataset.act, b.dataset.color);
  });

  // Note popover for a new passage
  function openNote(anchor, rect, existing) {
    closePop();
    pop = el(doc, `<div class="kit-pop" role="dialog" aria-label="Note">
      <p class="kit-quote">“${esc(anchor.text)}”</p>
      <textarea placeholder="What do you think about this?">${esc(existing ? existing.note : "")}</textarea>
      <div class="kit-row"><span class="kit-spacer"></span><button class="kit-btn" data-x="cancel">Cancel</button><button class="kit-btn primary" data-x="save">Save note</button></div>
    </div>`);
    doc.body.append(pop);
    place(pop, rect, true);
    const ta = pop.querySelector("textarea");
    ta.focus();
    // Save note keeps the passage even with no note. Closed any other way, only a typed note is kept.
    const saveNote = (closing) => {
      const note = ta.value.trim();
      if (closing && note === (existing ? existing.note || "" : "")) return;
      if (existing) api.update(existing.id, { note });
      else api.add(anchor, { note });
      toast(note ? "Note saved" : "Highlight saved");
    };
    keepDraft = () => saveNote(true);
    const save = () => { closePop(false); saveNote(false); };
    pop.addEventListener("click", (e) => { const x = e.target.closest("[data-x]")?.dataset.x; if (x === "cancel") closePop(false); if (x === "save") save(); });
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save(); });
  }
  api.openNote = (anchor, rect) => openNote(anchor, rect || { top: 0, bottom: 0, left: 0, width: 0 });

  // The meaning card. A saved word opens at once; for other words it asks the page, which saves them
  // too, even if this card is closed first. It has no text box, so a phone's keyboard stays down.
  const AI_SETTINGS = { off: "#/settings", "not-set-up": "#/settings", unauthorized: "#/settings?section=devices" };
  function openMeaning(at, word, tapped) {
    const rangeNow = () => { const p = locate(at); return p && api.rangeAt(p[0], p[1]); };
    const r = rangeNow();
    if (!r) return;
    closePop();
    if (hasHL) { const active = new Highlight(r); active.priority = 1; CSS.highlights.set("kit-active", active); }
    const card = pop = el(doc, `<div class="kit-pop kit-meaning" role="dialog" aria-label="Meaning" tabindex="-1">
      <p class="kit-asked">${esc(at.text)}</p>
      <div class="kit-answer" aria-live="polite"></div>
    </div>`);
    doc.body.append(card);
    const answer = card.querySelector(".kit-answer");
    // The card changes size with its text, so it's placed again, but it never jumps over what you scrolled on to.
    const show = (inner) => {
      answer.innerHTML = inner;
      const box = rangeNow()?.getBoundingClientRect();
      if (box && box.bottom > 0 && box.top < win.innerHeight) place(card, box);
    };
    const showMeaning = (meaning) => show(`<p class="kit-said">${esc(meaning)}</p>
      ${word?.note?.trim() ? `<p class="kit-own">${esc(word.note)}</p>` : ""}
      ${word ? `<div class="kit-row"><a class="kit-btn" href="#/notes?view=words">${icon("check")}Saved to My Words</a><span class="kit-spacer"></span><button class="kit-btn danger" data-x="remove">${icon("trash")}Remove</button></div>`
        : `<p class="kit-tag">This word wasn’t saved.</p>`}`);
    const showProblem = ({ code, message, retry }) => show(`<p class="kit-said">${esc(message)}</p>
      ${retry ? `<div class="kit-row"><button class="kit-btn" data-x="retry">Try again</button></div>`
        : AI_SETTINGS[code] ? `<div class="kit-row"><a class="kit-btn" href="${AI_SETTINGS[code]}">Open Settings</a></div>` : ""}`);
    const ask = () => {
      show(`<p class="kit-wait">Finding the meaning…</p>`);
      opts.onMeaning({ anchor: at, ...sentenceAt(at.start, at.end) })
        .catch(() => ({ ok: false, code: "server", message: "Couldn’t find the meaning. Try again in a moment.", retry: true }))
        .then((got) => {
          if (pop !== card) return; // closed meanwhile
          if (!got.ok) { showProblem(got); return; }
          word = got.word;
          showMeaning(got.meaning);
        });
    };
    // Opened by a tap on the page, the card can come up under the finger. That same tap's click then
    // lands on it, just after, and must not press anything.
    const openedAt = Date.now();
    if (tapped) card.addEventListener("click", (e) => { if (Date.now() - openedAt < 500) { e.preventDefault(); e.stopPropagation(); } }, true);
    card.addEventListener("click", (e) => {
      const x = e.target.closest("[data-x]")?.dataset.x;
      if (x === "retry") { ask(); card.focus({ preventScroll: true }); }
      if (x === "remove") {
        const gone = plain(word);
        closePop(false); removeWord(gone);
        toast("Word removed", false, { label: "Undo", run: () => { putBackWord(gone); toast("Word restored"); } });
      }
    });
    place(card, r.getBoundingClientRect());
    if (word) showMeaning(word.lookup.meaning); else ask();
    card.focus({ preventScroll: true });
  }

  // Clicking a saved word or an existing highlight
  function caretOffset(x, y) {
    let node, off;
    if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(x, y); if (!p) return -1; node = p.offsetNode; off = p.offset; }
    else if (doc.caretRangeFromPoint) { const r = doc.caretRangeFromPoint(x, y); if (!r) return -1; node = r.startContainer; off = r.startOffset; }
    else return -1;
    return root.contains(node) ? api.offsetOf(node, off) : -1;
  }
  function hitTest(x, y) {
    const o = caretOffset(x, y);
    if (o < 0) return;
    // The right half of a last letter reads as the spot just after it, and so does the empty space
    // past the end of a line, so there the tap must also be on the words themselves.
    const onWords = (a, b) => [...(api.rangeAt(a, b)?.getClientRects() || [])].some((q) => x >= q.left - 8 && x <= q.right + 8 && y >= q.top - 8 && y <= q.bottom + 8);
    // A word inside a highlighted line wins there: the shortest passage opens, and on a tie the word.
    const [hit] = [...api.words, ...api.highlights]
      .filter(({ _pos: p }) => p && p[0] <= o && (o < p[1] || (o === p[1] && onWords(p[0], p[1]))))
      .sort((a, b) => a._pos[1] - a._pos[0] - (b._pos[1] - b._pos[0]));
    if (!hit) return;
    if (hit.lookup) openMeaning(hit, hit, true); else api.openHighlight(hit.id);
  }
  api.openHighlight = (id) => {
    const h = api.get(id); const r = h && api.rangeOf(h); if (!r) return;
    closePop();
    // The highlight you opened shows as selected (kit-active: an ink tint and underline), drawn
    // above its colour. ::highlight takes only colours and text decoration, so no outline.
    if (hasHL) { const active = new Highlight(r); active.priority = 1; CSS.highlights.set("kit-active", active); }
    pop = el(doc, `<div class="kit-pop" role="dialog" aria-label="Highlight">
      <div class="kit-row" style="margin:0 0 10px">${[...new Set([...chosen, canonColor(h.color)])].filter(isColor).map((c) => `<button class="kit-swatch" data-c="${esc(c)}" style="--sw:var(--sw-${esc(c)})" aria-label="${esc(colorName(c))}" aria-pressed="${canonColor(h.color) === c}"></button>`).join("")}<span class="kit-spacer"></span><span style="font-size:12px;color:var(--muted)">${esc(h.section || "")}</span></div>
      <textarea placeholder="Add a note…">${esc(h.note || "")}</textarea>
      ${marked.has(h.id) ? `<p class="kit-tag" style="margin:8px 0 0">${icon("notepad")}In notes</p>` : ""}
      <div class="kit-row wrap">
        ${opts.onToNotepad ? `<button class="kit-btn" data-x="tonotepad">${icon("notepad")}To notepad</button>` : ""}
        ${opts.onSendToNote ? `<button class="kit-btn" data-x="sendnote">${icon("sendnote")}Send to note…</button>` : ""}
      </div>
      <div class="kit-row">
        <button class="kit-btn" data-x="ask">${icon("sparkles")}Ask AI</button>
        <button class="kit-btn danger" data-x="delete">${icon("trash")}Remove</button>
        <span class="kit-spacer"></span>
        <button class="kit-btn primary" data-x="save">Done</button>
      </div>
    </div>`);
    doc.body.append(pop);
    place(pop, r.getBoundingClientRect(), true);
    const ta = pop.querySelector("textarea");
    // An edited note is saved however the popover closes (Done, Ask AI, tapping outside, Esc), except Remove.
    keepDraft = () => {
      const cur = api.get(id), note = ta.value.trim();
      if (cur && note !== (cur.note || "")) { api.update(id, { note }); toast("Note saved"); }
    };
    pop.addEventListener("click", (e) => {
      const c = e.target.closest("[data-c]")?.dataset.c;
      if (c) { api.update(id, { color: c }); pop.querySelectorAll("[data-c]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.c === c))); }
      const x = e.target.closest("[data-x]")?.dataset.x;
      if (x === "save") closePop();
      if (x === "delete") {
        const gone = plain(api.get(id) || h);
        closePop(false); api.remove(id);
        toast("Highlight removed", false, { label: "Undo", run: () => { api.putBack(gone); toast("Highlight restored"); } });
      }
      if (x === "ask") { closePop(); opts.onAsk && opts.onAsk({ text: h.text, section: h.section, anchor: h }); }
      if (x === "tonotepad" || x === "sendnote") { closePop(); const cur = api.get(id); const fn = x === "tonotepad" ? opts.onToNotepad : opts.onSendToNote; if (cur && fn) fn(plain(cur)); }
    });
  };

  // Keyboard shortcuts
  on(doc, "keydown", (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (t && t.closest("input, textarea, select, [contenteditable=true], [contenteditable='']")) { if (e.key === "Escape") { if (pop && pop.contains(t)) closePop(); else t.blur(); } return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = (e.key || "").toLowerCase();
    if (e.key === "Escape") {
      // One thing at a time: an open card, then More, then the toolbar and whatever the page closes.
      if (pop) { closePop(); return; }
      if (selRange && !extra.hidden && toolbar.classList.contains("is-open")) { setMore(false); place(toolbar, selRange.getBoundingClientRect()); return; }
      toolbar.classList.remove("is-open"); opts.onEscape && opts.onEscape();
      return;
    }
    if (currentRange()) {
      if (k === "h") { e.preventDefault(); selRange = currentRange().cloneRange(); doAction(null, chosen[0]); }
      if (k === "n") { e.preventDefault(); selRange = currentRange().cloneRange(); doAction("note"); }
      if (k === "a") { e.preventDefault(); selRange = currentRange().cloneRange(); doAction("ask"); }
      return;
    }
    if (k === "f") {
      if (opts.onToggleFocus) opts.onToggleFocus();
      else { html.dataset.focus = html.dataset.focus === "on" ? "off" : "on"; toast(html.dataset.focus === "on" ? "Focus mode on (F to exit)" : "Focus mode off"); }
    }
  });

  // ── Progress, resume and scroll direction ──
  const totalWords = countWords(root.textContent || "");
  api.totalWords = totalWords;
  api.totalMinutes = Math.max(1, Math.round(totalWords / 230));
  // Where you are is kept as a text offset (the line just under the sticky header) plus the next
  // few words, the same for every view, so it survives size, width and device changes.
  const LINE = opts.line ?? 72, BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, figure, table";
  function spotNow() {
    const r = root.getBoundingClientRect(), text = textIndex().text;
    let o = r.top >= LINE ? 0 : r.bottom <= LINE ? text.length : caretOffset(clamp(r.left + r.width / 2, 0, win.innerWidth - 1), LINE + 2);
    if (o < 0) { const b = [...root.querySelectorAll(BLOCKS)].find((b) => b.getBoundingClientRect().bottom > LINE); o = b ? api.offsetOf(b, 0) : 0; }
    return { offset: o, snippet: text.slice(o, o + 40) };
  }
  api.position = spotNow;
  // The page y of a saved spot, or null. If the text has changed, its words are looked for nearest the old offset.
  function spotY(p) {
    const text = textIndex().text;
    let o = clamp(Math.round(+p.offset) || 0, 0, text.length);
    const x = p.snippet || "";
    if (x && text.slice(o, o + x.length) !== x) {
      let best = -1;
      for (let i = text.indexOf(x); i !== -1; i = text.indexOf(x, i + 1)) if (best < 0 || Math.abs(i - o) < Math.abs(best - o)) best = i;
      if (best >= 0) o = best;
    }
    while (o < text.length && /\s/.test(text[o])) o++;
    while (o > 0 && (o >= text.length || /\s/.test(text[o]))) o--;
    const r = api.rangeAt(o, o + 1), box = r && r.getClientRects && [...r.getClientRects()].find((b) => b.height > 0);
    return box ? box.top + win.scrollY : null;
  }
  api.positionY = (p) => (p ? spotY(p) : null);
  // Back to where you were, unless that's near the start. Images above the spot can finish loading
  // later and push the text down, so the spot is held in place until you scroll, tap or type.
  // (Scrolling there ourselves isn't reading, so it saves nothing: see placedY.)
  let placedY = -1;
  const jumpTo = (y) => { win.scrollTo(0, y); placedY = win.scrollY; };
  function resume(p) {
    if (!p || !(+p.offset > 0)) return false;
    const y = spotY(p);
    if (y == null || y - LINE < win.innerHeight / 2) return false;
    jumpTo(y - LINE);
    toast("Picked up where you left off");
    let hold = true;
    const stop = () => { hold = false; };
    const pin = () => { const y = hold ? spotY(p) : null; if (y != null) jumpTo(y - LINE); };
    ["wheel", "touchstart", "pointerdown", "keydown"].forEach((t) => on(win, t, stop, { once: true, passive: true }));
    later(stop, 8000);
    root.querySelectorAll("img").forEach((img) => { if (!img.complete) on(img, "load", pin, { once: true }); });
    return true;
  }
  api.restore = resume;
  let lastY = win.scrollY, ticking = false, moved = false, saveT = 0;
  function savePlace() {
    cancel(saveT); saveT = 0;
    const p = spotNow();
    opts.onPosition && opts.onPosition({ ...p, progress: Math.round((api.progress || 0) * 1000) / 1000 });
  }
  api.savePosition = savePlace;
  // Called with the scroll event, or with nothing to just update the progress (which saves nothing).
  function onScroll(e) {
    if (e && win.scrollY !== placedY) moved = true;
    if (ticking) return;
    ticking = true;
    frame(() => {
      ticking = false;
      const y = win.scrollY, r = root.getBoundingClientRect(), ih = win.innerHeight;
      const pct = clamp((ih * 0.4 - r.top) / Math.max(1, r.height - ih * 0.2), 0, 1);
      html.dataset.scroll = y < 80 ? "top" : y > lastY + 4 ? "down" : y < lastY - 4 ? "up" : html.dataset.scroll || "top";
      lastY = y;
      api.progress = pct;
      opts.onProgress && opts.onProgress(pct, Math.max(0, Math.ceil((totalWords * (1 - pct)) / 230)));
      if (moved) { moved = false; cancel(saveT); saveT = later(savePlace, 300); }
    });
  }
  on(win, "scroll", onScroll, { passive: true });
  // Leaving or switching away: save a position that's still waiting to be saved.
  on(win, "pagehide", () => { if (saveT) savePlace(); });
  on(doc, "visibilitychange", () => { if (doc.hidden && saveT) savePlace(); });

  /** New settings (from this tab or another device): the toolbar's colours, then a repaint. */
  api.setSettings = (s) => {
    if (dead || !s) return;
    const next = validColors(s.colors);
    if (next.join() !== chosen.join()) { chosen = next; toolbar.querySelector(".kit-swatches").innerHTML = swatchHTML(); }
    frame(() => { paint(); opts.onLayout && opts.onLayout(); });
  };
  api.colors = () => [...chosen];

  // ── Wire up ──
  api.narrator = makeNarrator(root, api, opts.onNarration, { later, cancel, toast, win });
  on(root, "click", (e) => {
    const b = e.target instanceof Element && e.target.closest("[data-chart]");
    const t = b && (b.closest("figure") || root).querySelector("table");
    if (t) opts.onChart && opts.onChart(tableData(t), t);
  });
  adopt((opts.highlights || []).filter((h) => h && !h.deleted).map((h) => ({ ...h })));
  api.setWords(opts.words);
  (doc.fonts && doc.fonts.ready ? doc.fonts.ready : Promise.resolve()).then(() => {
    if (dead) return;
    paint();
    emitChange();
    resume(opts.position);
    onScroll();
  });
  if (!hasHL) later(() => toast("This browser can’t draw highlights yet"), 800);

  /** Removes everything the engine added. A note being typed and a position not yet saved are saved first. */
  api.destroy = () => {
    if (dead) return;
    closePop(true);
    if (saveT) savePlace();
    api.narrator.destroy();
    dead = true;
    offs.splice(0).forEach((off) => off());
    timers.forEach((t) => clearTimeout(t)); timers.clear();
    frames.forEach((id) => caf(id)); frames.clear();
    if (watch) watch.disconnect();
    toolbar.remove();
    if (pop) { pop.remove(); pop = null; }
    if (toastEl) { toastEl.remove(); toastEl = null; }
    style.remove();
    if (hasHL) HL_NAMES.forEach((n) => CSS.highlights.delete(n));
    delete html.dataset.scroll;
    delete html.dataset.focus;
  };
  api.isDestroyed = () => dead;
  return api;
}
