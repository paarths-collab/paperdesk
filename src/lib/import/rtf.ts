// Rich Text (.rtf): a stream of words and commands. What means something for reading is kept: headings, bold,
// italic, lists, table rows, footnotes and pictures, in whatever alphabet it was written.
import { beforeBlanks, escText, noteMark, notesHtml } from "./blocks";
import type { Converted } from "./collect";
import { madeItem, tooLong } from "./made";
import type { Work } from "./steps";
import { damaged, type Bytes } from "./zip";

const FILE_MAX = 60 * 1024 * 1024, DEPTH = 200;
const CHARSETS: Record<number, string> = { 0: "windows-1252", 128: "shift_jis", 129: "euc-kr", 134: "gbk", 136: "big5", 161: "windows-1253", 162: "windows-1254", 163: "windows-1258", 177: "windows-1255", 178: "windows-1256", 186: "windows-1257", 204: "windows-1251", 222: "windows-874", 238: "windows-1250" };
const PAGES: Record<number, string> = { 874: "windows-874", 932: "shift_jis", 936: "gbk", 949: "euc-kr", 950: "big5", 1250: "windows-1250", 1251: "windows-1251", 1252: "windows-1252", 1253: "windows-1253", 1254: "windows-1254", 1255: "windows-1255", 1256: "windows-1256", 1257: "windows-1257", 1258: "windows-1258", 65001: "utf-8" };
const LETTERS: Record<string, string> = { emdash: "—", endash: "–", lquote: "‘", rquote: "’", ldblquote: "“", rdblquote: "”", bullet: "•", tab: " ", emspace: " ", enspace: " ", qmspace: " ", zwnj: "\u200c", zwj: "\u200d" };
/** Groups whose words are not part of the text. */
const SKIP = /^(colortbl|filetb|listtable|listoverridetable|revtbl|rsidtbl|generator|themedata|colorschememapping|latentstyles|datastore|xmlnstbl|header|headerl|headerr|headerf|footer|footerl|footerr|footerf|object|objdata|nonshppict|shpinst|fldinst|pgdsctbl|pntext|pntxta|pntxtb|annotation|atnid|atnauthor|bkmkstart|bkmkend|xe|tc|private)$/;

interface State { skip: boolean; to: "body" | "font" | "style" | "title" | "author" | "pict" | "mark"; uc: number; font: number; bold: boolean; italic: boolean; size: number; up: string }
interface Para { html: string; text: string; size: number; level: number; list: boolean; bold: boolean }

export async function readRtf(file: File, work: Work): Promise<Converted> {
  if (file.size > FILE_MAX) throw tooLong();
  const b: Bytes = new Uint8Array(await file.arrayBuffer());
  const src = new TextDecoder("latin1").decode(b);
  // latin1 is read as windows-1252 by browsers: the bytes themselves are needed for other alphabets.
  if (!src.startsWith("{\\rtf")) throw damaged();
  let page = "windows-1252", fontNow = 0;
  const fonts = new Map<number, string>(), headings = new Map<number, number>();
  const stack: State[] = [];
  let s: State = { skip: false, to: "body", uc: 1, font: 0, bold: false, italic: false, size: 24, up: "" };

  let bytes: number[] = [], run = "", runKey = "", runTags: string[] = [];
  let para: Para = { html: "", text: "", size: 0, level: 0, list: false, bold: true };
  let style = 0, outline = 0, inTable = false, row: string[] = [], rows: string[] = [], items: string[] = [];
  const paras: (Para | { whole: string })[] = [], notes: { html: string }[] = [];
  let note = null as { state: number; html: string; outer: Para } | null;
  let pict = null as { type: string; hex: string } | null;
  let title = "", author = "", styleName = "", skipUnits = 0;
  const pictures: Bytes[] = [];

  const closeRun = () => {
    if (!run) return;
    para.html += runTags.reduceRight((html, t) => `<${t}>${html}</${t}>`, escText(run));
    run = "";
  };
  const say = (words: string) => {
    if (s.skip) return;
    if (s.to === "title") { title += words; return; }
    if (s.to === "author") { author += words; return; }
    if (s.to === "style") { styleName += words; return; }
    if (s.to === "pict") { if (pict) pict.hex += words; return; }
    if (s.to !== "body") return;
    const tags = [s.bold && "strong", s.italic && "em", s.up].filter(Boolean) as string[], key = tags.join();
    if (key !== runKey) { closeRun(); runKey = key; runTags = tags; }
    run += words;
    para.text += words;
    if (words.trim()) { para.size = Math.max(para.size, s.size); if (!s.bold) para.bold = false; }
  };
  /** Bytes wait for each other: some alphabets need two for a letter. */
  const flushBytes = () => {
    if (!bytes.length) return;
    const found = new TextDecoder(fonts.get(s.font) || page).decode(new Uint8Array(bytes));
    bytes = [];
    say(found);
  };
  const listOut = () => { if (items.length) paras.push({ whole: `<ul>${items.join("")}</ul>` }); items = []; };
  const tableOut = () => { if (rows.length) paras.push({ whole: `<table>${rows.join("")}</table>` }); rows = []; };
  const blank = (): Para => ({ html: "", text: "", size: 0, level: 0, list: false, bold: true });
  const endPara = () => {
    flushBytes();
    closeRun();
    if (note) { if (para.html) note.html += `<p>${para.html}</p>`; para = { ...blank(), list: para.list }; return; }
    if (inTable) { para.html += "<br>"; return; }
    tableOut();
    para.level = outline || headings.get(style) || 0;
    if (para.list && para.text.trim()) items.push(`<li>${para.html}</li>`);
    else { listOut(); if (para.html) paras.push(para); }
    para = { ...blank(), list: para.list };
  };

  const word = (name: string, n: number | undefined, i: number): number => {
    const on = n !== 0;
    if (name === "bin") return i + Math.max(0, n ?? 0);
    if (name === "u" && n !== undefined) { flushBytes(); say(String.fromCharCode(n < 0 ? n + 65536 : n)); skipUnits = s.uc; return i; }
    if (LETTERS[name]) { flushBytes(); say(LETTERS[name]); return i; }
    flushBytes();
    if (SKIP.test(name)) { s.skip = true; return i; }
    switch (name) {
      case "ansicpg": page = PAGES[n ?? 1252] ?? "windows-1252"; break;
      case "mac": page = "macintosh"; break;
      case "uc": s.uc = n ?? 1; break;
      case "fonttbl": s.to = "font"; break;
      case "stylesheet": s.to = "style"; break;
      case "info": s.to = "mark"; break;
      case "title": if (s.to === "mark") s.to = "title"; break;
      case "author": if (s.to === "mark") s.to = "author"; break;
      case "operator": case "company": case "doccomm": case "subject": case "keywords": case "creatim": case "revtim": s.skip = true; break;
      case "f": if (s.to === "font") fontNow = n ?? 0; else s.font = n ?? 0; break;
      case "fcharset": if (s.to === "font" && CHARSETS[n ?? 0]) fonts.set(fontNow, CHARSETS[n ?? 0]); break;
      case "s": style = n ?? 0; break;
      case "outlinelevel": if (s.to === "style") headings.set(style, (n ?? 0) + 1); else if ((n ?? 9) < 6) outline = (n ?? 0) + 1; break;
      case "pard": outline = 0; style = 0; inTable = false; para.list = false; break;
      case "plain": s.bold = false; s.italic = false; s.up = ""; s.size = 24; break;
      case "b": s.bold = on; break;
      case "i": s.italic = on; break;
      case "fs": s.size = n ?? 24; break;
      case "super": s.up = "sup"; break;
      case "sub": s.up = "sub"; break;
      case "nosupersub": s.up = ""; break;
      case "par": case "sect": case "page": endPara(); break;
      case "line": closeRun(); if (s.to === "body" && !s.skip) { para.html += "<br>"; para.text += " "; } break;
      case "intbl": inTable = true; break;
      case "cell": case "nestcell": closeRun(); row.push(`<td>${para.html.slice(0, beforeBlanks(para.html, para.html.length, ["<br>"]))}</td>`); para = blank(); break;
      case "row": case "nestrow": listOut(); if (row.length) rows.push(`<tr>${row.join("")}</tr>`); row = []; inTable = false; break;
      case "ls": para.list = true; break;
      case "listtext": s.skip = true; para.list = true; break;
      case "footnote": {
        if (note || s.skip) break;
        closeRun();
        notes.push({ html: "" });
        para.html += noteMark(notes.length);
        note = { state: stack.length, html: "", outer: para };
        para = blank();
        s.to = "body";
        s.up = "";
        break;
      }
      case "chftn": break;
      case "pict": pict = { type: "", hex: "" }; s.to = "pict"; break;
      case "pngblip": if (pict) pict.type = "png"; break;
      case "jpegblip": if (pict) pict.type = "jpeg"; break;
    }
    return i;
  };

  let i = 0, turns = 0;
  const n = src.length;
  while (i < n) {
    if (++turns % 20_000 === 0) { work.say("Reading the document", i, n); await work.step(); }
    const c = src[i];
    if (c === "{") {
      flushBytes();
      if (stack.length >= DEPTH) throw damaged();
      stack.push({ ...s });
      i++;
    } else if (c === "}") {
      flushBytes();
      const old = s;
      s = stack.pop() ?? s;
      if (note && stack.length < note.state) {
        closeRun();
        notes[notes.length - 1].html = note.html + (para.html ? `<p>${para.html}</p>` : "");
        para = note.outer;
        note = null;
      }
      if (old.to === "style" && s.to === "style") { const level = /^\s*heading ([1-6])/i.exec(styleName)?.[1]; if (level) headings.set(style, Number(level)); styleName = ""; style = 0; }
      if (old.to === "pict" && s.to !== "pict" && pict) {
        if (pict.type && pict.hex.length > 100 && !old.skip && pictures.length < 500) {
          const hex = pict.hex.replace(/\s+/g, ""), data = new Uint8Array(hex.length >> 1);
          for (let k = 0; k < data.length; k++) data[k] = parseInt(hex.substr(k * 2, 2), 16);
          closeRun();
          para.html += `<img data-pic="${pictures.push(data) - 1}" alt="">`;
        }
        pict = null;
      }
      i++;
    } else if (c === "\\") {
      const next = src[i + 1];
      if (next === "'") {
        if (skipUnits) skipUnits--;
        else bytes.push(parseInt(src.substr(i + 2, 2), 16) || 0);
        i += 4;
      } else if (/[a-z]/i.test(next ?? "")) {
        const m = /^\\([a-zA-Z]{1,32})(-?\d{1,10})? ?/.exec(src.slice(i, i + 48))!;
        i += m[0].length;
        i = word(m[1], m[2] === undefined ? undefined : Number(m[2]), i);
      } else {
        if (next === "*") s.skip = !/^\\\*\\shppict/.test(src.slice(i, i + 12));
        else if (next === "~") { flushBytes(); say("\u00a0"); }
        else if (next === "_") { flushBytes(); say("-"); }
        else if (next === "\\" || next === "{" || next === "}") { flushBytes(); say(next); }
        else if (next === "\n" || next === "\r") endPara();
        i += 2;
      }
    } else if (c === "\r" || c === "\n") i++;
    else {
      if (skipUnits) skipUnits--;
      else if (c.charCodeAt(0) < 128) { flushBytes(); say(c); }
      else bytes.push(b[i]);
      i++;
    }
  }
  endPara();
  listOut();
  tableOut();

  // The usual size of the body text: the one most letters have. Short lines clearly larger than it are headings.
  const count = new Map<number, number>();
  for (const p of paras) if (!("whole" in p)) count.set(p.size, (count.get(p.size) ?? 0) + p.text.length);
  const usual = [...count].sort((a, c) => c[1] - a[1])[0]?.[0] ?? 24;
  const large = (p: Para) => p.size >= usual * 1.2 && p.text.trim().length < 120 && /\p{L}|\p{N}/u.test(p.text);
  const sizes = [...new Set(paras.flatMap((p) => (!("whole" in p) && large(p) ? [p.size] : [])))].sort((a, c) => c - a);
  const parts: string[] = [];
  let waiting = "";
  for (const p of paras) {
    if ("whole" in p) waiting += p.whole;
    else {
      const level = p.level || (large(p) ? Math.min(6, sizes.indexOf(p.size) + 1) : 0);
      waiting += level ? `<h${level}>${p.html.replace(/<\/?strong>/g, "")}</h${level}>` : `<p>${p.html}</p>`;
    }
    if (waiting.length > 100_000) { parts.push(waiting); waiting = ""; }
  }
  parts.push(waiting + notesHtml(notes));
  return madeItem({ parts, extractor: "rtf", title: title.trim(), author: author.trim(), pictures: { bytes: async (name) => pictures[Number(name)] ?? new Uint8Array() } }, file, work);
}
