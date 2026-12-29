/* The reader engine: highlights, notes, the selection toolbar, read-aloud and reading position.
   Ported from prototypes/kit.js (with all its fixes). Highlights and notes are anchored to the
   exact words (offset + surrounding text) and drawn with the CSS Custom Highlight API, so the
   article's HTML is never changed.

   What changed from the prototype: nothing is kept in localStorage. Highlights, the reading
   position and settings come in through create() and go out through callbacks; updates from other
   tabs and devices come back in through api.setHighlights() / api.setSettings(). Everything the
   engine adds to the page (listeners, observers, timers, elements, its <style>) is removed by
   api.destroy(), so React can mount and unmount it freely. Types: kit.d.ts. */

import { HL_COLORS, canonColor, validColors } from "../lib/palette";
import { commandFor, keyFor, keyLabel, pressed } from "../lib/commands";
import { flatFormula } from "../lib/extract/formula";
import { passageWords } from "../lib/highlightWords";
import { DEFAULT_MEANINGS, colorName, labelOf, shortLabelOf } from "../lib/meanings";
import { firstWhere } from "../lib/values";
import { mdQuote, mdRemark } from "../lib/mdLines";
import { makeNarrator, pieces, readingBlocks } from "./narrator";
import { keepMarkRules } from "./markRules";
import { fitParts } from "./parts";
import { translatedByBrowser } from "../lib/translate";
export { pieces, readingBlocks };

// ── Small helpers ─────────────────────────────────────────────────────
export const ICONS = {
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.6a6.5 6.5 0 0 1 3.5 5.4"/>',
  podcast: '<path d="M3 4h12v9H8l-4 3v-3H3z"/><path d="M18 9h3v8h-1v3l-4-3h-5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  play: '<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1.2"/><rect x="14" y="4" width="4" height="16" rx="1.2"/>',
  "sentence-back": '<path d="M19 5.6v12.8a1 1 0 0 1-1.56.83L8 12.83a1 1 0 0 1 0-1.66l9.44-6.4A1 1 0 0 1 19 5.6z"/><rect x="4" y="4.8" width="2.4" height="14.4" rx="1"/>',
  "sentence-on": '<path d="M5 5.6v12.8a1 1 0 0 0 1.56.83L16 12.83a1 1 0 0 0 0-1.66l-9.44-6.4A1 1 0 0 0 5 5.6z"/><rect x="17.6" y="4.8" width="2.4" height="14.4" rx="1"/>',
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
  points: '<path d="M4 6h16" stroke-width="2.6"/><path d="M4 12h11M4 18h7"/>',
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
  bold: '<path d="M7 5h6.2a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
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
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  ruler: '<rect x="3" y="8" width="18" height="8" rx="2"/><path d="M7 8v3M11 8v4M15 8v3"/>',
  hand: '<path d="M9 11V4.5a1.5 1.5 0 0 1 3 0V10m0 .5V9a1.5 1.5 0 0 1 3 0v2m0-.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-.5a6 6 0 0 1-4.7-2.3L4 14.5a1.6 1.6 0 0 1 2.4-2L9 15"/>',
  line: '<path d="M4 12h16"/><path d="M4 6h16M4 18h10" opacity=".35"/>',
  sentence: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7.5 12h9"/>',
  gauge: '<path d="M4.5 18a9 9 0 1 1 15 0"/><path d="m12 14 4-5"/><circle cx="12" cy="14" r="1.4"/>',
  volume: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>',
  flag: '<path d="M5 21V4M5 4h12l-2 4 2 4H5"/>',
  filter: '<path d="M4 7h16M7 12h10M10 17h4"/>',
  pencil: '<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  help: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="m5.6 5.6 3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6"/>',
  ways: '<path d="M4 6h16M4 18h16"/><rect x="3" y="9.5" width="18" height="5" rx="2" fill="currentColor" fill-opacity=".22"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.8 10.6c.7.6.8 1.4.8 2.4h6c0-1 .1-1.8.8-2.4A6 6 0 0 0 12 3z"/>',
  cards: '<rect x="3" y="7" width="13" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-3"/>',
  task: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12 3 3 5-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9 6.6 19.8l1.1-6.1L3.2 9.4l6.1-.8z"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
};
export const FILLED_ICONS = new Set(["play", "pause", "sentence-back", "sentence-on"]);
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

// ── Base styles for what the engine puts on the page (pages set the colours through CSS variables) ──
const BASE_CSS = `
:root{--chart-1:var(--accent);--chart-2:var(--sw-mint);--chart-3:var(--sw-orange);--chart-4:var(--sw-pink);--chart-5:var(--sw-cyan);--chart-6:var(--sw-purple)}
::selection{background-color:color-mix(in srgb,var(--accent) 24%,transparent);color:inherit}
.i{width:18px;height:18px;flex:none;display:block}
.kit-toolbar{position:absolute;z-index:60;display:flex;flex-direction:column;max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);max-height:calc(100dvh - 16px);overflow-y:auto;overscroll-behavior:contain;box-sizing:border-box;padding:4px;border-radius:var(--kit-radius,10px);background:var(--kit-bg);color:var(--kit-fg);box-shadow:var(--kit-shadow,0 12px 32px rgba(0,0,0,.28));border:1px solid var(--kit-border,transparent);font:500 .8125rem/1 var(--ui-font,system-ui);white-space:nowrap;opacity:0;visibility:hidden;transform:translateY(4px);transition:opacity .14s,transform .14s,visibility 0s .14s;pointer-events:none;user-select:none;-webkit-user-select:none}
.kit-toolbar.is-open{opacity:1;visibility:visible;transform:none;transition-delay:0s;pointer-events:auto}
.kit-toolbar button{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;padding:7px 9px;border-radius:calc(var(--kit-radius,10px) - 4px)}
.kit-toolbar button[hidden]{display:none}
.kit-toolbar button:hover,.kit-toolbar button:focus-visible,.kit-toolbar button[aria-expanded=true]{background:var(--kit-hover,rgba(255,255,255,.13))}
.kit-toolbar button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
.kit-toolbar .i{width:16px;height:16px}
.kit-toolbar .kit-swatch{padding:7px 8px;font-size:.78125rem}
.kit-main{display:flex;align-items:center;gap:1px}
.kit-toolbar .kit-main button{flex:1;justify-content:center}
.kit-extra{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;margin-top:4px;padding-top:4px;border-top:1px solid var(--kit-sep,rgba(255,255,255,.2))}
.kit-extra[hidden]{display:none}
.kit-extra [data-extra]{display:contents}
.kit-toolbar .kit-extra button{white-space:normal;text-align:start;line-height:1.2;overflow-wrap:anywhere}
.kit-toolbar .kit-colors{grid-column:1/-1;display:flex;flex-direction:column;gap:2px;padding:4px 0}
.kit-colors > .kit-label{padding:0 8px;font-size:.75rem;opacity:.75}
.kit-swatches{display:grid;grid-template-columns:repeat(3,auto);gap:1px}
.kit-swatch::before{content:"";display:block;flex:none;width:14px;height:14px;border-radius:50%;background:var(--sw);box-shadow:inset 0 0 0 1px rgba(0,0,0,.12)}
@media (max-width:560px),(pointer:coarse){.kit-toolbar button{min-height:44px;box-sizing:border-box}}
@media (max-width:560px){.kit-main{flex-wrap:wrap}.kit-toolbar .kit-main button{flex:1 0 auto;flex-direction:column;gap:5px;padding:6px 4px;min-width:68px}}
.kit-pop .kit-tag{font-size:.75rem;color:var(--muted);display:inline-flex;align-items:center;gap:4px}
.kit-pop .kit-row.wrap{display:grid;grid-template-columns:1fr 1fr;gap:0 4px}
.kit-pop{position:absolute;z-index:62;width:min(320px,calc(100vw - 24px));max-height:calc(100vh - 16px);max-height:calc(100dvh - 16px);overflow-y:auto;overscroll-behavior:contain;padding:14px;border-radius:12px;background:var(--surface);color:var(--ink);border:1px solid var(--rule);box-shadow:0 18px 50px rgba(0,0,0,.2);font:.875rem/1.45 var(--ui-font);box-sizing:border-box}
.kit-pop textarea{display:block;width:100%;min-height:84px;resize:vertical;border:1px solid var(--rule);border-radius:8px;background:var(--bg);color:var(--ink);padding:10px;font:inherit;font-size:1rem;box-sizing:border-box;outline-offset:1px}
.kit-pop .kit-quote{margin:0 0 10px;color:var(--muted);font-family:var(--read-font);font-style:italic;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.kit-pop .kit-row{display:flex;align-items:center;gap:4px;margin-top:10px}
.kit-pop .kit-colors{display:grid;grid-template-columns:repeat(3,auto);gap:4px;margin:0 0 10px}
.kit-pop .kit-swatch{all:unset;cursor:pointer;display:flex;align-items:center;gap:6px;min-width:0;padding:7px 8px;border-radius:8px;border:1px solid transparent;font:500 .78125rem/1.2 var(--ui-font);color:var(--ink)}
.kit-pop .kit-swatch span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kit-pop .kit-swatch:hover,.kit-pop .kit-swatch:focus-visible{background:color-mix(in srgb,var(--ink) 7%,transparent)}
.kit-pop .kit-swatch[aria-pressed=true]{border-color:var(--ink)}
.kit-pop.kit-meaning{max-height:min(420px,calc(100vh - 16px));overflow:auto;overscroll-behavior:contain;outline:none}
.kit-meaning .kit-asked{margin:0 0 8px;font:600 1.0625rem/1.3 var(--read-font);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.kit-meaning .kit-said{margin:0;font-size:.9375rem;line-height:1.5;white-space:pre-line;overflow-wrap:anywhere}
.kit-meaning .kit-own{margin:8px 0 0;font-size:.875rem;opacity:.85;white-space:pre-line;overflow-wrap:anywhere}
.kit-meaning .kit-wait{margin:0;color:var(--muted)}
.kit-meaning .kit-tag{margin:8px 0 0}
.kit-meaning .kit-row{margin:8px -11px -6px}
.kit-meaning .kit-btn:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
@media (max-width:560px),(pointer:coarse){.kit-meaning .kit-btn{min-height:44px;box-sizing:border-box}}
.kit-btn{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;padding:8px 11px;border-radius:8px;font:500 .8125rem/1 var(--ui-font);color:var(--ink)}
.kit-btn:hover,.kit-btn:focus-visible{background:color-mix(in srgb,var(--ink) 8%,transparent)}
.kit-btn.primary,.kit-btn.primary:hover{background:var(--accent);color:var(--on-accent)}
.kit-btn.danger{color:var(--danger)}
.kit-btn .i{width:16px;height:16px}
.kit-spacer{flex:1}
.kit-toast{position:fixed;left:50%;top:calc(18px + env(safe-area-inset-top,0px));transform:translate(-50%,-8px);opacity:0;z-index:95;box-sizing:border-box;width:max-content;max-width:calc(100vw - 24px);padding:9px 16px;border-radius:20px;background:var(--kit-bg);color:var(--kit-fg);font:500 .8125rem/1.3 var(--ui-font);transition:.2s;pointer-events:none}
.kit-toast.is-on{opacity:1;transform:translate(-50%,0)}
.kit-toast:has(button){display:flex;align-items:center;padding:5px 6px 5px 16px}
.kit-toast.is-on:has(button){pointer-events:auto}
.kit-toast button{all:unset;position:relative;cursor:pointer;flex:none;white-space:nowrap;margin-left:10px;padding:8px 12px;border-radius:999px;font-weight:650;text-decoration:underline;text-underline-offset:3px}
.kit-toast button::after{content:"";position:absolute;inset:-6px 0}
.kit-toast button:hover{background:var(--kit-hover,rgba(255,255,255,.13))}
.kit-toast button:focus-visible{outline:2px solid currentColor;outline-offset:-2px}
::highlight(kit-note){text-decoration:underline dotted;text-underline-offset:5px}
::highlight(kit-meaning){text-decoration-line:underline;text-decoration-style:solid;text-decoration-thickness:1px;text-decoration-color:color-mix(in srgb,var(--ink) 50%,transparent);text-underline-offset:3px}
::highlight(kit-active){background-color:color-mix(in srgb,var(--ink) 14%,transparent);text-decoration-line:underline;text-decoration-style:solid;text-decoration-thickness:2px;text-decoration-color:var(--ink);text-underline-offset:5px}
::highlight(kit-flash){background-color:color-mix(in srgb,var(--accent) 34%,transparent)}
::highlight(kit-innotes){text-decoration-line:underline;text-decoration-style:solid;text-decoration-thickness:2px;text-decoration-color:var(--accent);text-underline-offset:7px}
::highlight(kit-find){background-color:color-mix(in srgb,var(--accent) 22%,transparent)}
::highlight(kit-find-now){background-color:color-mix(in srgb,var(--accent) 48%,transparent)}
::highlight(kit-said){background-color:color-mix(in srgb,var(--accent) 12%,transparent)}
::highlight(kit-word){background-color:color-mix(in srgb,var(--accent) 34%,transparent)}
.rp{display:flex;flex-direction:column;height:100%;min-height:0;font:.9375rem/1.5 var(--ui-font);color:var(--ink)}
.rp-tabs{display:flex;align-items:center;gap:2px;padding:6px 10px 0;border-bottom:1px solid var(--rule);flex:none;overflow-x:auto}
.rp-tabs button{all:unset;cursor:pointer;padding:12px 8px;font:500 .8125rem/1 var(--ui-font);color:var(--muted);border-bottom:2px solid transparent;margin-bottom:-1px;display:inline-flex;gap:6px;align-items:center;white-space:nowrap}
.rp-tabs button[aria-selected=true]{color:var(--accent);border-color:var(--accent)}
.rp-tabs .rp-close{margin-left:auto;border:0;padding:8px}
.rp-count:not(:empty){font-size:.6875rem;padding:2px 6px;border-radius:99px;background:color-mix(in srgb,var(--ink) 10%,transparent)}
.rp-body{flex:1;min-height:0;overflow:auto;padding:18px 20px 24px;overscroll-behavior:contain}
.rp-label{font:600 .6875rem/1 var(--ui-font);letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:0 0 10px}
.rp-quote{margin:0 0 10px;padding:2px 0 2px 12px;border-left:2px solid var(--accent);font-family:var(--read-font);font-style:italic;color:var(--muted)}
.rp-actions{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0 0 -10px}
.rp-meta{font-size:.75rem;color:var(--muted);margin-top:8px}
.rp-empty{color:var(--muted);margin:0 0 14px}
.rp-soon{margin:0 0 14px;padding:14px 16px;border:1px dashed var(--rule);border-radius:12px;color:var(--muted)}
.rp-soon b{display:block;color:var(--ink);margin-bottom:4px}
.rp-note{display:block;padding:4px 0 4px 12px;border-left:3px solid var(--hl);margin-bottom:18px}
.rp-note .jump{all:unset;cursor:pointer;display:block}
.rp-note .sec{display:block;font:600 .6875rem/1 var(--ui-font);letter-spacing:.1em;text-transform:uppercase;color:var(--muted);margin-bottom:6px}
.rp-note .q{display:block;font-family:var(--read-font);font-size:.9375rem}
.rp-note .n{display:block;margin-top:6px;font-size:.875rem;color:var(--muted);white-space:pre-wrap}
.rp-note textarea{display:block;width:100%;min-height:72px;margin-top:8px;resize:vertical;border:1px solid var(--rule);border-radius:8px;background:var(--bg);color:var(--ink);padding:8px 10px;font:inherit;font-size:1rem;box-sizing:border-box}
.rp-note .rp-actions{margin-top:2px}
.rp-chart{margin-bottom:22px}
.rp-chart h4{margin:0 0 8px;font-size:.9375rem}
.kit-chart{display:block;width:100%;height:auto;color:var(--ink)}
.kit-chart text{fill:currentColor;font:.6875rem var(--ui-font)}
.kit-chart .grid{stroke:var(--rule)}
.kit-chart .axis{fill:var(--muted)}
.kit-chart-empty{margin:0;color:var(--muted);font:.875rem/1.45 var(--ui-font)}
@media (max-width:21rem){.kit-swatches{grid-template-columns:repeat(2,auto)}}
@media (max-width:12rem){.kit-swatches,.kit-extra{grid-template-columns:minmax(0,1fr)}}
@media (max-width:19rem){.kit-pop .kit-colors{grid-template-columns:repeat(2,auto)}}
`;
// Highlighters: the hues and their strength on every page colour live in lib/palette.ts, their rules in markRules.ts.
const isColor = (id) => HL_COLORS.some((x) => x.id === canonColor(id));
export { colorName };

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
// Its own, plain cutting: the reading one (lib/sentences.ts) also splits a sentence that never ends into short
// lines, and here as much as fits around the words is wanted.
function plainEnds(text, lang) {
  try { return [...new Intl.Segmenter(lang || undefined, { granularity: "sentence" }).segment(text)].map((s) => s.index + s.segment.length); }
  catch { return [...text.matchAll(/[.!?…]+["'”’)\]]*\s+/g)].map((m) => m.index + m[0].length).concat(text.length); }
}
/** The sentence (or sentences) holding [s, e), as [start, end). A very long one is cut around those words. */
function sentenceAround(text, s, e, lang) {
  let from = 0, to = text.length;
  for (const end of plainEnds(text, lang)) {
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
const HL_NAMES = ["note", "meaning", "active", "flash", "said", "word", "innotes", "find", "find-now", ...HL_COLORS.map((c) => c.id)].map((n) => "kit-" + n);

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
  style.textContent = BASE_CSS;
  doc.head.prepend(style);
  offs.push(keepMarkRules(doc));

  // ── Toast ──
  let toastEl = null, toastTimer = 0, warnUntil = 0, standing = null;
  /**
   * `action` ({ label, run }) adds one button, e.g. Undo, and keeps the message up longer. With `stays` (the Undo of a
   * highlight) it is kept beside whatever is said right after: what a colour does has its own line, and button.
   */
  function toast(msg, warn, action) {
    if (dead) return;
    // A save warning stays readable: a plain message right after it is dropped.
    const now = Date.now();
    if (!warn && now < warnUntil) return;
    if (action?.stays) standing = { action, until: now + 3000 };
    const kept = standing && now < standing.until && standing.action !== action && standing.action.label !== action?.label ? standing.action : null;
    if (!toastEl) { toastEl = el(doc, '<div class="kit-toast" role="status" aria-live="polite"></div>'); doc.body.append(toastEl); }
    toastEl.textContent = msg;
    for (const a of [kept, action]) {
      if (!a) continue;
      const b = el(doc, `<button type="button">${esc(a.label)}</button>`);
      b.addEventListener("click", () => { toastEl.classList.remove("is-on"); toastEl.textContent = ""; if (a === standing?.action) standing = null; a.run(); });
      toastEl.append(b);
    }
    toastEl.classList.add("is-on");
    cancel(toastTimer);
    const ms = kept || action ? 7000 : warn ? 4000 : 2200;
    if (warn) warnUntil = now + ms;
    toastTimer = later(() => { if (!toastEl) return; toastEl.classList.remove("is-on"); toastEl.querySelectorAll("button").forEach((b) => b.remove()); }, ms);
  }

  let chosen = validColors(opts.settings && opts.settings.colors);
  let meanings = (opts.settings && opts.settings.meanings) || DEFAULT_MEANINGS, ownKeys = (opts.settings && opts.settings.keys) || {};
  const api = { root, highlights: [], words: [], icon, toast, progress: 0 };

  // ── Events: parts of the reader outside this file follow along with api.on(name, fn) ──
  const subs = new Map();
  api.on = (name, fn) => {
    if (!subs.has(name)) subs.set(name, new Set());
    subs.get(name).add(fn);
    return () => { subs.get(name)?.delete(fn); }; // the engine may be gone by now
  };
  const emit = (name, data) => {
    for (const fn of [...(subs.get(name) || [])]) { try { fn(data); } catch (e) { console.error("Paperdesk:", e); } }
  };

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
    return (index = { nodes, starts, ends, at, text: parts.join("") });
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
  /** The parts under each heading (h2, else h3, else h4), with what comes before the first one as "Introduction". */
  // Headings a text hasn't got, given from outside (a contents list the person had made). The HTML stays as it is.
  let given = [], givenKey = "[]";
  api.setSections = (list) => {
    const key = JSON.stringify(list);
    if (key === givenKey) return;
    given = list; givenKey = key; textIndex().parts = undefined;
  };
  /** A heading may be written over several lines in the HTML. */
  const oneLine = (s) => s.replace(/\s+/g, " ").trim();
  /** The paragraph a place is in. */
  const paragraphAt = (offset) => {
    const at = api.rangeAt(offset, offset + 1)?.startContainer.parentElement, el = at?.closest("p,li,blockquote,pre,h1,h4,h5,h6,dt,dd,td,figcaption,div");
    return el && el !== root && root.contains(el) ? el : at;
  };
  api.sections = () => {
    const x = textIndex();
    if (x.parts) return x.parts;
    let hs = [...root.querySelectorAll("h2")];
    if (!hs.length) hs = [...root.querySelectorAll("h3")];
    if (!hs.length) hs = [...root.querySelectorAll("h4")];
    const out = hs.length || !given.length ? hs.map((el) => ({ title: oneLine(el.textContent), start: api.offsetOf(el, 0), end: 0, el })).filter((p) => p.start >= 0)
      : given.map(({ title, start }) => ({ title, start, end: 0, el: paragraphAt(start) })).filter((p) => p.el);
    if (!out.length || x.text.slice(0, out[0].start).trim()) out.unshift({ title: "Introduction", start: 0, end: 0, el: null });
    out.forEach((p, i) => { p.end = i + 1 < out.length ? out[i + 1].start : x.text.length; });
    return (x.parts = out);
  };
  // The part a place is in: the same parts as the contents, so every list names the same one.
  api.sectionAt = (offset) => {
    const all = api.sections(), k = firstWhere(0, all.length, (i) => !(all[i].start <= offset));
    return all[Math.max(0, k - 1)].title;
  };

  let marked = new Set();
  function paint() {
    if (!hasHL || dead) return;
    const groups = { note: [], innotes: [] }, drawn = [];
    HL_COLORS.forEach(({ id }) => { groups[id] = []; });
    for (const h of api.highlights) {
      const r = api.rangeOf(h);
      if (!r) continue;
      drawn.push({ h, r });
      if (h.note) groups.note.push(r.cloneRange());
      if (marked.has(h.id)) groups.innotes.push(r.cloneRange());
    }
    // A highlight with shorter ones inside it is drawn around them: the colours lie over each other in a fixed order,
    // so the inner one could not be seen with half of the pairs.
    drawn.sort((a, b) => a.h._pos[0] - b.h._pos[0] || b.h._pos[1] - a.h._pos[1]);
    drawn.forEach(({ h, r }, i) => {
      const [start, end] = h._pos, group = groups[isColor(h.color) ? canonColor(h.color) : "yellow"];
      let from = start, cut = false;
      for (let k = i + 1; k < drawn.length && drawn[k].h._pos[0] < end; k++) {
        const [a, b] = drawn[k].h._pos;
        if (b > end || b - a >= end - start) continue;
        if (a > from) group.push(api.rangeAt(from, a));
        from = Math.max(from, b);
        cut = true;
      }
      if (!cut) group.push(r);
      else if (end > from) group.push(api.rangeAt(from, end));
    });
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
  const emitChange = () => { if (dead) return; const list = listOut(); if (opts.onChange) opts.onChange(list); emit("list", list); };
  function adopt(list) {
    api.highlights = list;
    paint(); // finds each passage again (h._pos), so the list can be kept in reading order
    if (!hasHL) list.forEach((h) => { h._pos = locate(h); }); // (no painting here, but tapping and recolouring need them)
    // Highlights from before the breaks were kept get them here; they are saved with the next change made to them.
    for (const h of list) if (h._pos && (!h.words || passageWords(h) !== h.words)) Object.assign(h, readAs(...h._pos));
    list.sort((a, b) => (a._pos ? a._pos[0] : a.start) - (b._pos ? b._pos[0] : b.start));
  }
  // Undo and redo: for every change made here, the change that takes it back (the last 100 while the item is open).
  let undos = [], redos = [];
  const inverse = (op, before) =>
    op.add ? { id: op.id, remove: true }
    : !before ? null
    : op.remove ? { id: op.id, add: plain(before) }
    : { id: op.id, patch: Object.fromEntries(Object.keys(op.patch).filter((k) => k !== "updatedAt").map((k) => [k, before[k]])) };
  /** `by`: "you" for a change just made, "undo" or "redo" for one taken back or made again. */
  function commit(op, by = "you") {
    pending.push(op);
    const before = api.get(op.id), back = inverse(op, before);
    adopt(applyOp(api.highlights, op));
    const after = api.get(op.id);
    const type = op.add ? "add" : op.remove ? "remove" : "update";
    const highlight = type === "remove" ? { ...plain(before || { id: op.id }), deleted: true, updatedAt: op.at } : after && plain(after);
    if (by === "you" && back) { undos.push(back); if (undos.length > 100) undos.shift(); redos = []; }
    if (highlight && opts.onHighlightsChange) opts.onHighlightsChange(listOut(), { type, highlight });
    emitChange();
    if (highlight) emit("op", { type, highlight, before: before ? plain(before) : null, by });
    return back;
  }
  function step(from, to, by) {
    for (let op; (op = from.pop());) {
      // A saved word removed (`back`: put it in again) or put back. Skipped when it is that way already.
      if (op.word) {
        if (api.words.some((w) => w.id === op.word.id) === op.back) continue;
        (op.back ? putBackWord : removeWord)(op.word);
        to.push({ word: op.word, back: !op.back });
        return op.back ? "wordBack" : "wordGone";
      }
      // Skip what no longer applies: changed here, then removed on another device (or the other way round).
      if (op.add ? api.get(op.id) : !api.get(op.id)) continue;
      const at = Date.now();
      const back = commit(op.add ? { id: op.id, add: { ...op.add, updatedAt: at, deleted: false }, at } : op.remove ? { ...op, at } : { ...op, patch: { ...op.patch, updatedAt: at }, at }, by);
      if (back) to.push(back);
      return op.add ? "add" : op.remove ? "remove" : "update";
    }
    return null;
  }
  /** Takes back the last change made here; returns what that did ("add", "update", "remove") or null when there is nothing left. */
  api.undo = () => step(undos, redos, "undo");
  api.redo = () => step(redos, undos, "redo");
  api.canUndo = () => undos.length > 0;
  api.canRedo = () => redos.length > 0;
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

  // The words from one place to another as they are read, when that isn't the plain text between them: the item's text
  // has nothing between two paragraphs, list items or cells, none of a <br>, and only a formula's bare letters. Gives
  // {words}, with {wordsFor} when a formula is written out (lib/highlightWords.ts), else null.
  const BREAKS = "p,div,li,ul,ol,h1,h2,h3,h4,h5,h6,blockquote,pre,dt,dd,dl,table,tr,td,th,caption,figure,figcaption,section,article,header,footer,aside,details,summary";
  function readAs(start, end) {
    const r = api.rangeAt(start, end);
    if (!r || (r.startContainer === r.endContainer && !r.startContainer.parentElement.closest("math"))) return null;
    const walk = doc.createTreeWalker(root);
    walk.currentNode = r.startContainer;
    let out = "", was = null, br = false, broke = false, formula = null;
    for (let n = r.startContainer; n; n = n === r.endContainer ? null : walk.nextNode()) {
      if (n.nodeType === 1) { br ||= n.tagName === "BR"; continue; }
      if (n.nodeType !== 3) continue;
      const block = n.parentElement.closest(BREAKS), from = n === r.startContainer ? r.startOffset : 0;
      let piece = n.data.slice(from, n === r.endContainer ? r.endOffset : undefined);
      const math = n.parentElement.closest("math");
      if (math) {
        if (!piece || math === formula) continue;
        formula = math;
        piece = flatFormula(math);
      }
      if (!/\S/.test(piece)) { out += " "; continue; }
      if (was && (br || block !== was)) {
        const cells = !br && block.matches("td,th") && was.matches("td,th") && block.parentElement === was.parentElement;
        out += cells ? " " : "\n";
        broke = true;
      }
      out += block?.closest("pre") ? piece : piece.replace(/\s+/g, " ");
      was = block;
      br = false;
    }
    if (!broke && !formula) return null;
    const words = out.replace(/[^\S\n]*\n\s*/g, "\n").replace(/[^\S\n]+/g, " ").trim();
    return formula ? { words, wordsFor: textIndex().text.slice(start, end) } : { words };
  }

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
    return { start: s, end: e, text: text.slice(s, e), ...readAs(s, e), prefix: text.slice(Math.max(0, s - 32), s), suffix: text.slice(e, e + 32), section: api.sectionAt(s) };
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
  /** The text of [from, to) with a space where a new line starts and formulas written out, and `at` to find an offset of the article in it. */
  function spaced(from, to) {
    const { nodes, starts, ends, text } = textIndex();
    // Where it differs from the article: a space put in (no letters there, one here), or a formula written out.
    const edits = [];
    let out = "", formula = null;
    const edit = (page, cut, words) => { edits.push({ page, cut, put: words.length, here: out.length }); out += words; };
    for (let k = firstWhere(0, nodes.length, (i) => ends[i] > from); k < nodes.length && starts[k] < to; k++) {
      const math = nodes[k].parentElement.closest("math");
      if (math && math === formula) continue;
      formula = math;
      if (out && lineBetween(nodes[k - 1], nodes[k])) edit(starts[k], 0, " ");
      if (math) edit(api.offsetOf(math, 0), math.textContent.length, flatFormula(math));
      else out += text.slice(Math.max(from, starts[k]), Math.min(to, ends[k]));
    }
    return {
      text: out,
      at(o) {
        const e = edits.findLast((x) => x.page <= o);
        if (!e) return o - from;
        return o < e.page + e.cut ? e.here + (o === e.page ? 0 : e.put - 1) : e.here + e.put + o - e.page - e.cut;
      },
    };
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
  // With the browser's own page translation on, places in the text are not the item's own: nothing is saved at them.
  const changed = () => translatedByBrowser(root) && (toast("Your browser has translated this page, so nothing can be highlighted. Turn its translation off first.", true), true);
  api.add = (anchor, patch = {}) => {
    const now = Date.now();
    const h = { id: uid(), docId: opts.docId || "", color: chosen[0] || "yellow", note: "", created: now, ...anchor, ...patch, updatedAt: now, deleted: false };
    if (changed()) return h;
    commit({ add: h, id: h.id, at: now }); return api.get(h.id) || h;
  };
  api.update = (id, patch) => { const now = Date.now(); commit({ id, patch: { ...(patch || {}), updatedAt: now }, at: now }); return api.get(id); };
  api.remove = (id) => commit({ id, remove: true, at: Date.now() });
  /** Puts a removed highlight back as it was (same id, colour and note). */
  api.putBack = (h) => { if (dead || api.get(h.id)) return; const now = Date.now(); commit({ add: { ...h, updatedAt: now, deleted: false }, id: h.id, at: now }); };
  api.get = (id) => api.highlights.find((h) => h.id === id);
  /** It can't be saved any more: the highlight or word leaves the page, and there is no Undo that puts it back. */
  api.forget = (id) => {
    if (dead) return;
    const other = (s) => (s.word ? s.word.id : s.id) !== id;
    undos = undos.filter(other);
    redos = redos.filter(other);
    pending = pending.filter(other);
    wordOps = wordOps.filter(other);
    adopt(api.highlights.filter((h) => h.id !== id));
    adoptWords(api.words.filter((w) => w.id !== id));
    emitChange();
  };
  api.rectOf = (id) => { const h = api.get(id); const r = h && api.rangeOf(h); if (!r) return null; const b = (r.getClientRects && r.getClientRects()[0]) || r.getBoundingClientRect(); return { top: b.top + win.scrollY, left: b.left + win.scrollX, bottom: b.bottom + win.scrollY, height: b.height }; };
  let flashT = 0; // one timer: the end of one flash must not put out the next
  function flashRange(r) {
    if (!hasHL || !r) return;
    cancel(flashT);
    CSS.highlights.set("kit-flash", new Highlight(r));
    flashT = later(() => CSS.highlights.delete("kit-flash"), 1300);
  }
  api.flash = (h) => flashRange(api.rangeOf(h));
  const calm = () => !!(win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches);
  // Puts a place a share of the way down the window. Near places are glided to; far ones are jumped to, because the
  // parts of a long book passed on the way are only laid out as they come into view, which moves everything below
  // them. For the same reason the line is put right again over the next few frames.
  function bring(place, share) {
    const at = () => { const r = place(); if (!r) return null; const b = r.getBoundingClientRect(); return win.scrollY + b.top - win.innerHeight * share; };
    const top = at();
    if (top == null) return false;
    letGo();
    const to = place();
    emit("jump", api.offsetOf(to.startContainer, to.startOffset));
    const far = Math.abs(top - win.scrollY) > win.innerHeight * 3;
    win.scrollTo({ top, behavior: far || calm() ? "auto" : "smooth" });
    if (far && root.querySelector(".rd-part")) {
      let left = 5;
      const fix = () => { const y = at(); if (y != null && Math.abs(y - win.scrollY) > 2) win.scrollTo(0, y); if (--left > 0) frame(fix); };
      frame(fix);
    }
    return true;
  }
  // The places jumps started from, so there is always a way back.
  let trail = [], ahead = [];
  const spotKey = (p) => Math.round(p.offset / 200);
  const emitTrail = () => emit("trail", { back: trail.length, forward: ahead.length, from: trail[trail.length - 1]?.offset });
  // Looking something up isn't reading there. The place left stays the saved one until someone has come back to it,
  // or has settled in the new place (nav/WayBack.tsx says so).
  let parked = null;
  const elsewhere = () => { const y = parked ? spotY(parked) : null; return y != null && Math.abs(y - LINE - win.scrollY) > win.innerHeight * 0.75; };
  /** Remembers this place (or the one given) before going somewhere else (a contents entry, a search result, a highlight). */
  api.leave = (p = spotNow()) => {
    parked ||= p;
    // Left before (and since scrolled back to): no second entry, but the way back is offered again.
    if (trail.length && spotKey(trail[trail.length - 1]) === spotKey(p)) return emitTrail();
    trail.push(p); if (trail.length > 30) trail.shift();
    ahead = []; emitTrail();
  };
  /** Someone has settled where they are now, or wants to stay: from here on this is their place. */
  api.settled = () => { if (!parked) return; parked = null; cancel(saveT); saveT = later(savePlace, 300); };
  /** Is an earlier place still being kept for them (they went back to a highlight or a word)? */
  api.placeHeld = () => !!opts.placeHeld?.();
  /** They said so ("Stay here"): also where Tab left the page is theirs now. (Waiting there says no such thing.) */
  api.stay = () => { opts.onStay?.(); tabDone(); tabY = -1; onScroll(); api.settled(); };
  const goBack = (from, to) => {
    const p = from.pop();
    if (!p) return false;
    to.push(spotNow());
    const y = spotY(p);
    if (y != null) bring(() => rangeOfSpot(p), LINE / Math.max(1, win.innerHeight));
    emitTrail();
    return true;
  };
  api.back = () => goBack(trail, ahead);
  api.forward = () => goBack(ahead, trail);
  api.canGoBack = () => trail.length > 0;
  /** Is this rectangle far enough away that going there needs a way back? */
  const distant = (r) => { if (!r) return false; const b = r.getBoundingClientRect(); return b.bottom < -win.innerHeight * 0.5 || b.top > win.innerHeight * 1.5; };

  /** Scroll to a highlight or a saved word and flash it. False if its place can't be found. */
  api.scrollTo = (id) => {
    const find = () => { const x = api.get(id) || api.words.find((w) => w.id === id); return x ? api.rangeOf(x) : null; };
    const h = api.get(id) || api.words.find((w) => w.id === id), r = h && find();
    if (!r) return false;
    if (distant(r)) api.leave();
    bring(find, 0.32);
    later(() => api.flash(h), 350);
    return true;
  };

  /** Scroll to a passage by its text offsets and flash it (search results, links to a passage). */
  api.revealRange = (start, end) => {
    const find = () => api.rangeAt(start, end), r = find();
    if (!r) return false;
    if (distant(r)) api.leave();
    bring(find, 0.32);
    later(() => flashRange(find()), 350);
    return true;
  };
  /** Goes to a place in the text (a section, the start of a sentence) and puts it just under the header. */
  /** The very top, with the title. A place gone to like any other. */
  api.toTop = (behavior) => { emit("jump", 0); win.scrollTo({ top: 0, behavior }); };
  api.goTo = (offset, { remember = true, share = (LINE + 16) / Math.max(1, win.innerHeight) } = {}) => {
    const text = textIndex().text;
    let o = clamp(Math.round(offset) || 0, 0, Math.max(0, text.length - 1));
    while (o < text.length - 1 && /\s/.test(text[o])) o++;
    const find = () => api.rangeAt(o, o + 1), r = find();
    if (!r) return false;
    if (remember && distant(r)) api.leave();
    return bring(find, share);
  };
  /** Where a saved spot (or link) is in the text now, looking for its words when the text has changed. */
  api.findSpot = (p) => spotOffset(p);
  // About where a place is on the page, without laying out the parts of a long book that aren't on screen.
  api.yOf = (offset) => {
    const x = textIndex();
    if (!x.boxes) x.boxes = [...root.querySelectorAll(".rd-part")].map((el) => { const at = api.offsetOf(el, 0); return { el, start: at, end: at + el.textContent.length }; });
    const part = x.boxes.find((b) => offset < b.end);
    if (part) {
      const b = part.el.getBoundingClientRect();
      if (b.bottom < -win.innerHeight || b.top > win.innerHeight * 2) return b.top + win.scrollY + (b.height * Math.max(0, offset - part.start)) / Math.max(1, part.end - part.start);
    }
    const r = api.rangeAt(offset, Math.min(x.text.length, offset + 1)), b = r && ((r.getClientRects && r.getClientRects()[0]) || r.getBoundingClientRect());
    return b ? b.top + win.scrollY : null;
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
  api.markdown = (meta, list = api.highlights) => {
    const a = meta || opts.article || {};
    const lines = [`# ${a.title || "Article"}`, "", `${a.author || ""} · ${a.source || ""}`.replace(/^ · | · $/g, "").trim(), ""];
    if (a.goal) lines.push(`**Reading goal:** ${a.goal}`, "");
    let sec = "";
    for (const h of list) {
      if (h.section !== sec) { sec = h.section; lines.push(`## ${sec || "Introduction"}`, ""); }
      lines.push(mdQuote(passageWords(h)), "");
      if (h.note) lines.push(mdRemark(h.note), "");
    }
    return lines.join("\n");
  };

  // ── Selection toolbar ──
  // Each colour stands next to what it means, so nobody has to tell the colours apart.
  const swatchName = (c) => { const label = labelOf(c, meanings), name = colorName(c); return label === name ? name : `${label} (${name.toLowerCase()})`; };
  const swatchHTML = () => chosen.map((c, i) => `<button class="kit-swatch" data-color="${c}" style="--sw:var(--sw-${c})" aria-label="Highlight ${esc(swatchName(c))}" title="${esc(swatchName(c))}${ownKeys.digits === "" ? "" : `, key ${i + 1}`}${i === 0 && keyFor("highlight", ownKeys) ? ` or ${esc(keyLabel(keyFor("highlight", ownKeys)))}` : ""}">${esc(shortLabelOf(c, meanings))}</button>`).join("");
  // What other parts of the reader can do with a passage (explain it, make a card…): see api.setActions.
  let actions = [];
  const actionHTML = (more) => actions.filter((a) => !!a.more === more).map((a) => `<button data-act="${esc(a.id)}" title="${esc(a.title || a.label)}">${icon(a.icon)}<span class="kit-label">${esc(a.label)}</span></button>`).join("");
  const toolbar = el(doc, `<div class="kit-toolbar" role="toolbar" aria-label="Selection actions">
    <div class="kit-main">
      <button data-act="meaning" title="What does this mean?"${opts.onMeaning ? "" : " hidden"}>${icon("book")}<span class="kit-label">Meaning</span></button>
      <button data-act="highlight" title="Highlight (H)">${icon("highlight")}<span class="kit-label">Highlight</span></button>
      <button data-act="note" title="Add a note (N)">${icon("note")}<span class="kit-label">Note</span></button>
      <button data-act="more" title="More actions" aria-expanded="false" aria-controls="kit-extra">${icon("more")}<span class="kit-label">More</span></button>
    </div>
    <div class="kit-extra" id="kit-extra" role="group" aria-label="More actions" hidden>
      <div class="kit-colors"><span class="kit-label">Colours</span><span class="kit-swatches">${swatchHTML()}</span></div>
      <span data-extra="main"></span>
      <span data-extra="more"></span>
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
  /**
   * Buttons for a selected passage from other parts of the reader: { id, label, icon, title?, more?, run(anchor, highlight) }.
   * They are under More; those with `more` come after the others. The same ids work as keyboard commands.
   */
  api.setActions = (list) => {
    actions = [...(list || [])];
    toolbar.querySelector('[data-extra="main"]').innerHTML = actionHTML(false);
    toolbar.querySelector('[data-extra="more"]').innerHTML = actionHTML(true);
  };
  // Pressing the toolbar must not clear the selection it acts on, with a mouse, a finger or a pen.
  // Stopping a touch's default also stops its click, so on touch screens a tap runs its button on
  // touchend instead (and a click that still follows is ignored).
  const keepSelection = (e) => { if (e.cancelable) e.preventDefault(); };
  on(toolbar, "pointerdown", keepSelection);
  on(toolbar, "mousedown", keepSelection);
  let tapFrom = null, tappedAt = 0;
  // A menu taller than the window is left to the finger to scroll: the tap is still taken on touchend.
  on(toolbar, "touchstart", (e) => { if (toolbar.scrollHeight <= toolbar.clientHeight) keepSelection(e); const t = e.touches[0]; tapFrom = t ? [t.clientX, t.clientY] : null; }, { passive: false });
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
    // All of it stays in the window: above the words instead when there is no room below, else at the nearest edge.
    // (A pop-up lies over the bars at the top and at the foot, so it may use that room too.)
    if (top + h > sy + ih - 8 && rect.top - h - 10 >= (below ? 8 : 64)) top = rect.top + sy - h - 10;
    top = clamp(top, sy + 8, Math.max(sy + 8, sy + ih - h - 8));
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
  let wide = win.innerWidth;
  on(win, "resize", () => {
    if (selRange && toolbar.classList.contains("is-open")) place(toolbar, selRange.getBoundingClientRect());
    // (Only another width moves the words. Another height is mostly the keyboard, and the browser then brings the text field into view.)
    if (win.innerWidth !== wide) { wide = win.innerWidth; turned = Date.now() + 500; if (hold()) settle(); }
    layoutMoved();
  });

  /** The page has a new shape (window size, text size, typeface): heights that are only estimated are worked out again. */
  function layoutMoved() { fitParts(root); opts.onLayout && opts.onLayout(); emit("layout"); }

  function doAction(act, color) {
    const r = selRange || currentRange();
    if (!r) return;
    if (act === "more") { setMore(extra.hidden); place(toolbar, r.getBoundingClientRect()); return; } // taller or shorter now
    if (act === "highlight") color = chosen[0];
    const anchor = anchorFrom(r);
    if (!anchor) return;
    const clear = () => { win.getSelection()?.removeAllRanges(); toolbar.classList.remove("is-open"); selRange = null; };
    if ((color || act === "meaning" || act === "note" || act === "tonotepad" || act === "sendnote") && changed()) { clear(); return; }
    // Same words again: change the colour instead of stacking a second highlight.
    const same = api.highlights.find((h) => h._pos && h._pos[0] === anchor.start && h._pos[1] === anchor.end);
    if (color) {
      clear();
      if (same) api.update(same.id, { color });
      else {
        // Said first, so that what the colour does has its say after.
        let id = "";
        toast("Highlighted", false, { label: "Undo", stays: true, run: () => { if (!api.get(id)) return; api.remove(id); toast("Highlight undone"); } });
        id = api.add(anchor, { color }).id;
      }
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
    if (act === "ask") { clear(); opts.onAsk && opts.onAsk({ text: passageWords(anchor), section: anchor.section, anchor }); }
    if (act === "search") { clear(); opts.onSearch && opts.onSearch({ text: anchor.text, anchor }); }
    if (act === "chart") { const t = (r.startContainer.parentElement || r.startContainer).closest("table"); clear(); if (t) opts.onChart && opts.onChart(tableData(t), t); }
    if (act === "listen") { clear(); if (!opts.onCommand || opts.onCommand("listen", { offset: anchor.start }) === false) api.narrator.playAt(anchor.start); }
    if (act === "copy") {
      const a = opts.article || {};
      const by = [a.author, a.title].filter(Boolean).join(", ");
      const p = win.navigator.clipboard?.writeText(`“${passageWords(anchor)}”${by ? `\n— ${by}` : ""}`);
      if (p) p.then(() => toast("Copied with citation"), () => toast("Copy blocked by the browser")); else toast("Copy blocked by the browser");
      clear();
    }
    const added = actions.find((x) => x.id === act);
    if (added) { clear(); added.run(anchor, same ? plain(same) : null); }
  }
  on(toolbar, "click", (e) => {
    const b = e.target.closest("button"); if (!b || Date.now() - tappedAt < 800) return; // a tap already ran it
    doAction(b.dataset.act, b.dataset.color);
  });

  // Note popover for a new passage
  function openNote(anchor, rect, existing) {
    closePop();
    pop = el(doc, `<div class="kit-pop" role="dialog" aria-label="Note">
      <p class="kit-quote">“${esc(passageWords(anchor))}”</p>
      <textarea data-wiki placeholder="What do you think about this?">${esc(existing ? existing.note : "")}</textarea>
      <div class="kit-row"><span class="kit-spacer"></span><button class="kit-btn" data-x="cancel">Cancel</button><button class="kit-btn primary" data-x="save">Save note</button></div>
    </div>`);
    doc.body.append(pop);
    place(pop, rect, true);
    const ta = pop.querySelector("textarea");
    ta.focus();
    // Save note keeps the passage even with no note. Closed any other way, only a typed note is kept.
    // (made: the highlight saved when the app was put away with the words still here.)
    let made = null;
    const saveNote = (closing) => {
      const note = ta.value.trim(), had = made ? api.get(made) : existing;
      if (closing && note === (had ? had.note || "" : "")) return;
      if (had) api.update(had.id, { note });
      else made = api.add(anchor, { note }).id;
      toast(note ? "Note saved" : "Highlight saved");
    };
    keepDraft = () => saveNote(true);
    const save = () => { closePop(false); saveNote(false); };
    const cancelNote = () => { closePop(false); if (made) api.remove(made); };
    pop.addEventListener("click", (e) => { const x = e.target.closest("[data-x]")?.dataset.x; if (x === "cancel") cancelNote(); if (x === "save") save(); });
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save(); });
  }
  api.openNote = (anchor, rect) => openNote(anchor, rect || { top: 0, bottom: 0, left: 0, width: 0 });

  // The meaning card. A saved word opens at once; for other words it asks the page, which saves them
  // too, even if this card is closed first. It has no text box, so a phone's keyboard stays down.
  const AI_SETTINGS = { off: "#/settings?section=ai", "not-set-up": "#/settings?section=ai", unauthorized: "#/settings?section=devices" };
  function openMeaning(at, word, tapped) {
    const rangeNow = () => { const p = locate(at); return p && api.rangeAt(p[0], p[1]); };
    const r = rangeNow();
    if (!r) return;
    closePop();
    if (hasHL) { const active = new Highlight(r); active.priority = 1; CSS.highlights.set("kit-active", active); }
    const card = pop = el(doc, `<div class="kit-pop kit-meaning" role="dialog" aria-label="Meaning" tabindex="-1">
      <p class="kit-asked">${esc(passageWords(at))}</p>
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
      <p class="kit-tag">Written by AI. It can be wrong.</p>
      ${word?.note?.trim() ? `<p class="kit-own">${esc(word.note)}</p>` : ""}
      ${word ? `<div class="kit-row"><a class="kit-btn" href="#/notes?view=words">${icon("check")}Saved to My Words</a><span class="kit-spacer"></span><button class="kit-btn danger" data-x="remove">${icon("trash")}Remove</button></div>`
        : `<p class="kit-tag">This word wasn’t saved.</p>`}`);
    // Without an answer the dictionary (Look up, after/) can still be asked, if the reader has it.
    const lookUp = () => actions.find((a) => a.id === "define");
    const showProblem = ({ code, message, retry }) => {
      const first = retry ? `<button class="kit-btn" data-x="retry">Try again</button>` : AI_SETTINGS[code] ? `<a class="kit-btn" href="${AI_SETTINGS[code]}">Open Settings</a>` : "";
      const also = code !== "too-long" && lookUp() ? `<button class="kit-btn" data-x="define">Look up</button>` : "";
      show(`<p class="kit-said">${esc(message)}</p>
      ${first || also ? `<div class="kit-row">${first}${also}</div>` : ""}`);
    };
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
      if (x === "define") { const a = lookUp(); closePop(); a?.run(at, null); }
      if (x === "remove") {
        const gone = plain(word);
        closePop(false); removeWord(gone);
        undos.push({ word: gone, back: true }); if (undos.length > 100) undos.shift(); redos = [];
        toast("Word removed", false, { label: "Undo", run: () => { putBackWord(gone); toast("Word restored"); } });
      }
    });
    place(card, r.getBoundingClientRect());
    if (word) showMeaning(word.lookup.meaning); else ask();
    card.focus({ preventScroll: true });
  }

  // Clicking a saved word or an existing highlight
  function caretOffset(x, y) {
    // In the empty space below a page Chrome answers with text from somewhere else (it forgets the scrolling).
    if (doc.elementFromPoint?.(x, y) === doc.documentElement) return -1;
    let node, off;
    if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(x, y); if (!p) return -1; node = p.offsetNode; off = p.offset; }
    else if (doc.caretRangeFromPoint) { const r = doc.caretRangeFromPoint(x, y); if (!r) return -1; node = r.startContainer; off = r.startOffset; }
    else return -1;
    return root.contains(node) ? api.offsetOf(node, off) : -1;
  }
  // The same when something lies over the page (a sheet, a window): the block under it, the line at that height, and
  // in it the letter at that place. Lines follow each other downwards, so halving finds theirs.
  function offsetUnder(x, y) {
    const at = (h) => [...(doc.elementsFromPoint?.(x, h) || [])].find((e) => e !== root && root.contains(e) && !e.classList.contains("rd-part"));
    const near = [0, 8, -8, 16, -16, 24, -24].find((d) => at(y + d)); // between two blocks: the nearer one
    if (near === undefined) return -1;
    y += near;
    const block = at(y);
    const start = api.offsetOf(block, 0), end = start + block.textContent.length;
    const box = (o) => [...(api.rangeAt(o, o + 1)?.getClientRects() || [])].find((r) => r.height && r.width);
    // A space that isn't drawn has no box: the next letter from there that has one, or the one before.
    const drawn = (o, step = 1) => { for (let i = o, n = 0; n < 60 && i >= start && i < end; i += step, n++) { const r = box(i); if (r) return r; } };
    const first = (a, passed) => { let b = end; while (a < b) { const m = (a + b) >> 1, r = drawn(m); if (!r || passed(r)) b = m; else a = m + 1; } return a; };
    const line = (at) => { const a = first(start, (r) => r.bottom > at); return [a, first(a, (r) => r.top > at)]; };
    let [from, to] = line(y);
    if (from === to) { // between two lines: the nearer one
      const up = drawn(from - 1, -1), down = drawn(from);
      if (up || down) [from, to] = line(!up || (down && down.top - y < y - up.bottom) ? down.top + 1 : up.bottom - 1);
    }
    let best = from, off = Infinity;
    // Every letter of the line: it can run from right to left, or both ways.
    for (let i = from; i < to; i++) { const r = box(i), d = r ? Math.max(r.left - x, x - r.right, 0) : Infinity; if (d <= off) { best = i; off = d; } }
    return Math.min(best, Math.max(start, end - 1));
  }
  function textAt(x, y) { const o = caretOffset(x, y); return o < 0 ? offsetUnder(x, y) : o; }
  function hitTest(x, y) {
    if (html.dataset.marks === "off") return; // highlights are out of sight (after/hide.ts), so nothing here says it can be pressed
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
      <div class="kit-colors" role="group" aria-label="What this highlight is">${[...new Set([...chosen, canonColor(h.color)])].filter(isColor).map((c) => `<button class="kit-swatch" data-c="${esc(c)}" style="--sw:var(--sw-${esc(c)})" aria-label="${esc(swatchName(c))}" title="${esc(swatchName(c))}" aria-pressed="${canonColor(h.color) === c}"><span>${esc(shortLabelOf(c, meanings))}</span></button>`).join("")}</div>
      ${h.section ? `<p class="kit-tag" style="margin:0 0 8px">${esc(h.section)}</p>` : ""}
      <textarea data-wiki placeholder="Add a note…">${esc(h.note || "")}</textarea>
      ${marked.has(h.id) ? `<p class="kit-tag" style="margin:8px 0 0">${icon("notepad")}In notes</p>` : ""}
      <div class="kit-row wrap">
        ${opts.onToNotepad ? `<button class="kit-btn" data-x="tonotepad">${icon("notepad")}To notepad</button>` : ""}
        ${opts.onSendToNote ? `<button class="kit-btn" data-x="sendnote">${icon("sendnote")}Send to note…</button>` : ""}
        ${actions.map((a) => `<button class="kit-btn" data-x="act:${esc(a.id)}">${icon(a.icon)}${esc(a.label)}</button>`).join("")}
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
    // With a mouse the cursor is in the note, where someone would type. (Not on a touch screen: its keyboard would cover the text.)
    if (!touchy) { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); }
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
        toast("Highlight removed", false, { label: "Undo", stays: true, run: () => { api.putBack(gone); toast("Highlight restored"); } });
      }
      if (x === "ask") { closePop(); opts.onAsk && opts.onAsk({ text: passageWords(h), section: h.section, anchor: h }); }
      if (x === "tonotepad" || x === "sendnote") { closePop(); const cur = api.get(id); const fn = x === "tonotepad" ? opts.onToNotepad : opts.onSendToNote; if (cur && fn) fn(plain(cur)); }
      if (x && x.startsWith("act:")) { closePop(); const cur = api.get(id), a = actions.find((y) => y.id === x.slice(4)); if (cur && a) a.run(plain(cur), plain(cur)); }
    });
  };

  // Keyboard shortcuts (the list, and the person's own keys: lib/commands.ts). What isn't done here goes to
  // opts.onCommand, which returns false when nothing took it.
  const UNDONE = { add: "Highlight restored", update: "Change undone", remove: "Highlight undone", wordBack: "Word restored", wordGone: "Word removed" }, REDONE = { add: "Highlighted again", update: "Change made again", remove: "Highlight removed", wordBack: "Word restored", wordGone: "Word removed" };
  /** Does one command. With words selected, `mark` and `highlight` can be given a colour. */
  api.run = (id, arg) => {
    if (id === "undo" || id === "redo") {
      standing = null; // taken back another way: the button of a message would take back something else
      const did = id === "undo" ? api.undo() : api.redo();
      toast(did ? (id === "undo" ? UNDONE : REDONE)[did] : id === "undo" ? "Nothing to undo" : "Nothing to redo");
      return true;
    }
    if (id === "back" || id === "forward") return id === "back" ? api.back() : api.forward();
    // A command that says which place it is about (an offer's "Explain") means that one, whatever is selected by now.
    const r = arg?.offset === undefined ? currentRange() : null;
    if (r) {
      const act = id === "highlight" ? null : id;
      if (act === null || ["note", "ask"].includes(act) || actions.some((a) => a.id === act)) {
        selRange = r.cloneRange();
        doAction(act, act === null ? (arg && arg.color) || chosen[0] : undefined);
        return true;
      }
    }
    if (id === "focus") {
      if (opts.onToggleFocus) opts.onToggleFocus();
      else { html.dataset.focus = html.dataset.focus === "on" ? "off" : "on"; toast(html.dataset.focus === "on" ? "Focus mode on (F to exit)" : "Focus mode off"); }
      return true;
    }
    return opts.onCommand ? opts.onCommand(id, arg) !== false : false;
  };
  on(doc, "keydown", (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (e.defaultPrevented) return;
    if (t && t.closest("input, textarea, select, [contenteditable=true], [contenteditable='']")) { if (e.key === "Escape") { if (pop && pop.contains(t)) closePop(); else t.blur(); } return; }
    if (e.key === "Escape" && !(e.metaKey || e.ctrlKey || e.altKey)) {
      // One thing at a time: an open card, then More, then the toolbar and whatever the page closes.
      if (pop) { closePop(); return; }
      if (selRange && !extra.hidden && toolbar.classList.contains("is-open")) { setMore(false); place(toolbar, selRange.getBoundingClientRect()); return; }
      toolbar.classList.remove("is-open"); opts.onEscape && opts.onEscape(); return;
    }
    // An open window or menu keeps the keys to itself: nothing happens unseen on the page behind it. (Closed sheets stay
    // in the page as inert. The desktop's small card of reading settings lies beside the page, so it isn't one of these.)
    if (doc.querySelector('[aria-modal="true"]:not([inert]), [role=menu], .kit-pop, dialog[open]')) return;
    const press = pressed(e), selected = !!currentRange();
    // 1–6: the colours of the menu, for the selected words or else the sentence being read.
    const color = press && ownKeys.digits !== "" && /^[1-9]$/.test(press) ? chosen[press - 1] : undefined;
    if (color) { if (api.run(selected ? "highlight" : "mark", { color })) e.preventDefault(); return; }
    // Enter and Space belong to the button or link they are on.
    if ((press === "enter" || press === "space") && t && t.closest("button, a, summary, [role=button]")) return;
    const id = commandFor(press, ownKeys, selected);
    if (id && api.run(id)) e.preventDefault();
  });

  // ── Progress, resume and scroll direction ──
  const totalWords = countWords(root.textContent || "");
  api.totalWords = totalWords;
  let pace = 230;
  api.totalMinutes = Math.max(1, Math.round(totalWords / pace));
  /** The person's own reading speed, once it is known, for the minutes left. */
  api.setPace = (wpm) => { pace = clamp(+wpm || 230, 60, 1000); api.totalMinutes = Math.max(1, Math.round(totalWords / pace)); onScroll(); };
  // Where you are is kept as a text offset (the line just under the sticky header) plus the next
  // few words, the same for every view, so it survives size, width and device changes.
  const LINE = opts.line ?? 72, BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, figure, table";
  // The first block that reaches below the line, for when something lies over the words. In a long book its part is
  // found first: measuring every block above would lay out the whole book.
  function blockAtLine() {
    const below = (el) => el.getBoundingClientRect().bottom > LINE, parts = [...root.querySelectorAll(".rd-part")], from = parts.findIndex(below);
    for (const p of from < 0 ? [root] : parts.slice(from)) { const b = [...p.querySelectorAll(BLOCKS)].find(below); if (b) return b; }
    return null;
  }
  function spotNow() {
    const r = root.getBoundingClientRect(), text = textIndex().text;
    if (!r.width && !r.height) return { offset: 0, snippet: text.slice(0, 40) }; // not laid out
    let o = r.top >= LINE ? 0 : r.bottom <= LINE ? text.length : textAt(clamp(r.left + r.width / 2, 0, win.innerWidth - 1), LINE + 2);
    if (o < 0) { const b = blockAtLine(); o = b ? api.offsetOf(b, 0) : 0; }
    return { offset: o, snippet: text.slice(o, o + 40) };
  }
  api.position = spotNow;
  // The text offset of a saved spot. If the text has changed, its words are looked for nearest the old offset.
  function spotOffset(p) {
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
    return o;
  }
  const rangeOfSpot = (p) => { const o = spotOffset(p); return api.rangeAt(o, o + 1); };
  // The page y of a saved spot, or null.
  function spotY(p) {
    const r = rangeOfSpot(p), box = r && r.getClientRects && [...r.getClientRects()].find((b) => b.height > 0);
    return box ? box.top + win.scrollY : null;
  }
  api.positionY = (p) => (p ? spotY(p) : null);
  /** The text offset at a point of the window (-1 outside the article, and where something lies over it). */
  api.offsetAt = caretOffset;
  /** The same, whatever lies over the article: a sheet, a window, a card. */
  api.textAt = textAt;
  // ── Keeping your place ──
  // On opening, the page goes back to where you were. From then on the words at the reading line stay where they are
  // on the screen when the page changes shape: another text size, a phone that is turned, a picture or a typeface that
  // arrives late. They are let go when you scroll, touch or type, and held again where you come to rest.
  // (Scrolling there ourselves isn't reading, so it saves nothing: see placedY.)
  let held = null, restT = 0, turned = 0, framesLeft = 0, placedY = -1, placedAt = -1;
  const jumpTo = (y) => { win.scrollTo(0, y); placedY = win.scrollY; };
  /** Puts the held words back in their place. */
  function pin() {
    const y = held ? spotY(held.p) : null;
    if (y == null) return;
    held.y = y;
    if (Math.abs(y - held.from - win.scrollY) > 1) jumpTo(y - held.from);
  }
  /** The same for the moments in which a page finds its shape: a long book's parts settle over the first frames. */
  function settle() {
    const again = () => { pin(); if (--framesLeft > 0) frame(again); }, idle = framesLeft <= 0;
    framesLeft = root.querySelector(".rd-part") ? 6 : 2;
    pin();
    if (idle) frame(again);
  }
  /** Did the browser scroll by itself? It does so to make up for something above that became taller, and when a phone is turned. */
  const byItself = () => !!held && (Date.now() < turned || Math.abs((spotY(held.p) ?? held.y) - held.y) > 1);
  const reading = () => { const r = root.getBoundingClientRect(); return r.height > 0 && r.top < LINE && r.bottom > LINE; };
  const inSight = (o) => { const y = o == null || o < 0 ? null : api.yOf(o); return y != null && y >= win.scrollY && y <= win.scrollY + win.innerHeight; };
  /** What a guide or a window marks as being read, while it is in sight: that is where someone's eyes are. */
  const inView = () => { const o = api.markedPlace?.(); return inSight(o) ? o : null; };
  const spotAt = (o) => ({ offset: o, snippet: textIndex().text.slice(o, o + 40) });
  function keep() {
    if (held || !reading()) return;
    const o = inView(), p = o == null ? spotNow() : spotAt(o), y = spotY(p);
    if (y != null) held = { p, from: y - win.scrollY, y };
  }
  // What a key or a click let go of: if nothing has scrolled when the page changes shape, they are still the words.
  // (The browser's zoom is a key and then another width; the panel's button is a click and then a narrower column.)
  let loose = null;
  function letGo() { if (held) loose = { ...held, at: win.scrollY }; held = null; cancel(restT); restT = later(keep, 400); }
  const hold = () => { if (!held && loose && Math.abs(loose.at - win.scrollY) < 1) held = loose; return !!held; };
  ["wheel", "touchstart", "touchmove", "pointerdown", "keydown"].forEach((t) => on(win, t, letGo, { passive: true }));
  // The column gets another width (the window, the browser's zoom, the panel or the contents beside the text): the
  // words at the reading line are put back in the same frame.
  if (win.ResizeObserver) {
    let width = root.clientWidth;
    const watched = new win.ResizeObserver(() => {
      if (root.clientWidth === width) return;
      width = root.clientWidth;
      turned = Date.now() + 500;
      fitParts(root);
      if (hold()) settle();
    });
    watched.observe(root);
    offs.push(() => watched.disconnect());
  }
  // Tab only brings a button or a link into view. That isn't reading there: nothing is saved of it, and when it went
  // far there is a way back. (tabbed: the place being read when Tab was pressed, kept only while the page may still be
  // moving because of it. What moves the page later, a guide or a screen reader reading on, sends no key or touch.)
  // (tabY: where that left the page. Waiting there isn't reading there either, until something else moves it.)
  let tabbed = null, tabT = 0, tabY = -1;
  const tabDone = () => { cancel(tabT); tabbed = null; };
  // (The frame after the wait: a slow page hears of its scroll before that.)
  const tabWait = () => { cancel(tabT); tabT = later(() => frame(tabDone), 400); };
  on(win, "keydown", (e) => {
    if (e.key === "Tab") { tabbed ||= spotNow(); tabWait(); }
    else if (!["Shift", "Control", "Alt", "Meta"].includes(e.key)) tabDone();
  }, true);
  on(doc, "focusin", () => { if (tabbed) tabWait(); });
  ["wheel", "touchstart", "pointerdown"].forEach((t) => on(win, t, tabDone, { passive: true, capture: true }));
  const strayed = () => { const y = spotY(tabbed); if (y != null && Math.abs(y - LINE - win.scrollY) > win.innerHeight * 0.75) api.leave(tabbed); };
  on(root, "load", pin, true); // pictures: this event only passes by on its way down
  if (doc.fonts && doc.fonts.addEventListener) on(doc.fonts, "loadingdone", () => { fitParts(root); if (held) settle(); });
  /** Call what this returns once the page has changed shape (text size, spacing, typeface): the words at the reading
   *  line are put back where they were on the screen. */
  api.holdPlace = () => {
    if (dead) return () => {};
    keep();
    const was = held;
    return () => { if (dead) return; fitParts(root); if (was) { held = was; settle(); } };
  };
  /** Where a saved spot is on the page, or null when it's so near the start that the page opens at the top. */
  const farY = (p) => { const y = p && +p.offset > 0 ? spotY(p) : null; return y == null || y - LINE < win.innerHeight / 2 ? null : y; };
  /** The place the page was opened at (or a window left it at), for as long as nobody has scrolled. */
  api.openedAt = () => (placedAt >= 0 && win.scrollY === placedY ? placedAt : null);
  /** A window has put the page at the sentence it reached: that is the place now, though it isn't the top line. */
  api.placed = (offset) => { placedAt = offset; placedY = win.scrollY; tabDone(); tabY = -1; savePlace(); };
  function resume(p) {
    // Marked as not started: from the beginning. (Not told by progress 0: it says that for the first 1% too.)
    if (p?.restart) return false;
    const y = farY(p);
    if (y == null) {
      // So near the start that the page opens at the top: it is still where they stopped.
      if (p && +p.offset > 0) { placedAt = spotOffset(p); placedY = win.scrollY; }
      return false;
    }
    jumpTo(y - LINE);
    placedAt = spotOffset(p);
    held = { p, from: LINE, y };
    settle();
    const note = opts.positionNote ?? "Picked up where you left off";
    if (note) toast(note);
    return true;
  }
  api.restore = resume;
  // While someone listens, the sentence they hear is their place. After a pause it stays that until they scroll it off
  // the screen. (still: nobody has scrolled since; waits: the voice is only paused, so the sentence can come back.)
  let heard = -1, speaking = false, told = -1, still = true, waits = false;
  function heardAt() {
    if (heard < 0 || speaking || still || doc.hidden) return heard;
    const y = api.yOf(heard), seen = y != null && y >= win.scrollY && y <= win.scrollY + win.innerHeight;
    if (!seen && !waits) heard = -1;
    return seen ? heard : -1;
  }
  let lastY = win.scrollY, ticking = false, moved = false, saveT = 0, savedAt = 0;
  let lastSaved = opts.position ? +opts.position.offset : null;
  function savePlace() {
    cancel(saveT); saveT = 0; savedAt = Date.now();
    // (Heard: they asked for the voice there, so that is their place wherever they came from.)
    if (!speaking && elsewhere()) return;
    // A voice asked for here says this is where they are, as "Stay here" does.
    if (speaking) opts.onStay?.();
    const heardNow = heardAt(), theirs = heardNow >= 0 ? heardNow : inView();
    // Tab moved the page here: from there, only a sentence they hear or chose is saved.
    if ((tabbed || win.scrollY === tabY) && theirs == null) return;
    parked = null;
    const o = theirs ?? api.openedAt(), p = o == null ? spotNow() : spotAt(o);
    lastSaved = p.offset;
    if (!translatedByBrowser(root)) opts.onPosition && opts.onPosition({ ...p, progress: Math.round((api.progress || 0) * 1000) / 1000 });
  }
  api.savePosition = savePlace;
  function tellProgress(pct) {
    // Nothing to read (pictures of pages, say) is never partly or wholly read.
    if (!totalWords) pct = 0;
    // Rounded like totalMinutes, so a text that takes 2 minutes has 2 minutes left when one begins.
    const left = speaking ? api.narrator.state().minutesLeft : pct >= 1 ? 0 : Math.max(1, Math.round((totalWords * (1 - pct)) / pace));
    api.progress = pct;
    opts.onProgress && opts.onProgress(pct, left);
    emit("move", { pct, left });
  }
  /** How far the sentence they hear is, measured like the line their eyes are on (see onScroll). Null: their eyes lead. */
  function heardShare() {
    const o = heardAt(), y = o < 0 ? null : api.yOf(o), r = root.getBoundingClientRect();
    return y == null ? null : clamp((y - win.scrollY - r.top) / Math.max(1, r.height - win.innerHeight * 0.2), 0, 1);
  }
  // Called with the scroll event, or with nothing to just update the progress (which saves nothing).
  function onScroll(e) {
    if (e && win.scrollY !== placedY) {
      if (byItself()) pin();
      else if (tabbed) { letGo(); placedAt = -1; tabY = win.scrollY; strayed(); }
      else { letGo(); moved = true; placedAt = -1; tabY = -1; still = false; }
    }
    if (ticking) return;
    ticking = true;
    frame(() => {
      ticking = false;
      const y = win.scrollY, r = root.getBoundingClientRect(), ih = win.innerHeight;
      // Scrolled to the very bottom is all of it, also in a window so tall that the last lines never get to the reading line.
      const tall = doc.documentElement.scrollHeight;
      const pct = tall > ih && y + ih >= tall - 2 ? 1 : clamp((ih * 0.4 - r.top) / Math.max(1, r.height - ih * 0.2), 0, 1);
      const way = y < 80 ? "top" : y > lastY + 4 ? "down" : y < lastY - 4 ? "up" : html.dataset.scroll || "top";
      // Only when it changes: writing it again would make the browser draw all highlighted text anew, in every frame.
      if (html.dataset.scroll !== way) html.dataset.scroll = way;
      lastY = y;
      tellProgress(heardShare() ?? (tabbed ? api.progress ?? 0 : pct));
      if (moved) { moved = false; cancel(saveT); saveT = later(savePlace, 300); }
    });
  }
  on(win, "scroll", onScroll, { passive: true });
  // Leaving or switching away: save a position that's still waiting to be saved (a guide or a window can have gone on
  // without the page moving).
  const unsaved = () => !!saveT || speaking || (inView() ?? lastSaved) !== lastSaved;
  // (A note still being typed goes too: a phone may end the app while it is in the background.)
  const putAway = () => { keepDraft?.(); if (unsaved()) savePlace(); };
  on(win, "pagehide", putAway);
  on(doc, "visibilitychange", () => { if (doc.hidden) putAway(); });

  // A text that needs no scrolling is never saved by a scroll: once it has been in front of someone for as long as
  // its words take, it has been read.
  function readWhole() {
    if (!totalWords) return;
    let seconds = Math.max(5, Math.ceil((totalWords / pace) * 60));
    const tick = () => {
      const r = root.getBoundingClientRect();
      // (All of it on the first screen: what lies below it, its buttons, may still make the page scroll a little.)
      if (dead || !r.height || r.bottom + win.scrollY > win.innerHeight || parked) return;
      if (!doc.hidden && --seconds <= 0) { tellProgress(1); savePlace(); return; }
      later(tick, 1000);
    };
    later(tick, 1000);
  }

  /** New settings (from this tab or another device): the toolbar's colours, then a repaint. */
  api.setSettings = (s) => {
    if (dead || !s) return;
    const next = validColors(s.colors), was = swatchHTML();
    chosen = next; meanings = s.meanings || meanings; ownKeys = s.keys || ownKeys;
    const now = swatchHTML();
    if (now !== was) toolbar.querySelector(".kit-swatches").innerHTML = now;
    if (s.voice) { api.narrator.setVoice(s.voice.name || ""); api.narrator.setRate(s.voice.rate || 1); }
    frame(() => { paint(); layoutMoved(); });
  };
  api.colors = () => [...chosen];

  // ── Wire up ──
  api.narrator = makeNarrator({
    root, win, hasHighlights: hasHL, slow: (offset) => api.slow?.(offset) ?? 1, offsetOf: api.offsetOf, rangeAt: api.rangeAt, toast, later, cancel,
    text: () => textIndex().text, words: () => totalWords, here: () => api.openedAt() ?? spotNow().offset,
    onState(state) {
      // A passage read as help leaves their place, and the progress, where they are.
      if (state.aside) { opts.onNarration && opts.onNarration(state); emit("narration", state); return; }
      const at = state.sentence ? state.sentence[0] : -1, was = speaking, follows = was || state.playing || (at >= 0 && at !== told);
      speaking = state.playing; told = at; waits = state.active;
      // The place and the progress go along with the voice (the page may stand still, or be in a tab nobody sees).
      if (follows) { still = true; if (at >= 0) heard = at; }
      opts.onNarration && opts.onNarration(state);
      emit("narration", state);
      if (!follows) return;
      tellProgress(state.ended === "text" ? 1 : heardShare() ?? api.progress ?? 0);
      // Saved when it starts and stops, and every few seconds in between.
      if (!speaking || !was || Date.now() - savedAt > 8000) savePlace();
    },
    onWord(place) { emit("word", place); },
  });
  if (opts.settings && opts.settings.voice) { api.narrator.setVoice(opts.settings.voice.name || ""); api.narrator.setRate(opts.settings.voice.rate || 1); }
  on(root, "click", (e) => {
    const b = e.target instanceof Element && e.target.closest("[data-chart]");
    const t = b && (b.closest("figure") || root).querySelector("table");
    if (t) opts.onChart && opts.onChart(tableData(t), t);
  });
  fitParts(root);
  adopt((opts.highlights || []).filter((h) => h && !h.deleted).map((h) => ({ ...h })));
  api.setWords(opts.words);
  resume(opts.position);
  (doc.fonts && doc.fonts.ready ? doc.fonts.ready : Promise.resolve()).then(() => {
    if (dead) return;
    fitParts(root);
    paint();
    emitChange();
    if (held) settle();
    onScroll();
    if (!(opts.position?.progress >= 1)) readWhole();
  });
  if (!hasHL) later(() => toast("This browser can’t draw highlights yet"), 800);

  /** Removes everything the engine added. A note being typed and a position not yet saved are saved first. */
  api.destroy = () => {
    if (dead) return;
    closePop(true);
    if (unsaved()) savePlace();
    api.narrator.destroy();
    dead = true;
    subs.clear();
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
