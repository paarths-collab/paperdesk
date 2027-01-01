// What `[[` offers while writing: items, notes and ideas by name. Plain DOM, so that the note editor, the text fields
// of highlight notes and the reader's own pop-ups can all use it.
import { linkName, rememberLink, targets, type Target } from "../../lib/conceptStore";
import { fold } from "../../lib/search";
import { KIND_NAME } from "./Picture";
import "./also.css";

export const OPENING = /\[\[([^[\]\n]{0,40})$/;
const MOST = 8;

export interface LinkMenu {
  /** What has been typed after `[[`, and where the cursor is on the screen. */
  update(query: string, at: { x: number; top: number; bottom: number }): void;
  /** Arrows, Enter, Tab and Escape while it is open. True: it was taken. */
  key(e: KeyboardEvent): boolean;
  close(): void;
}

let menus = 0;
/** `field` is what is being written in: the focus stays there, so it is told which choice Enter will take. */
export function openLinkMenu(field: HTMLElement, onPick: (t: Target) => void, onDismiss: () => void): LinkMenu {
  const box = document.createElement("div"), say = document.createElement("div"), id = `link-menu-${++menus}`;
  box.id = id;
  box.className = "link-menu";
  say.className = "link-say";
  say.setAttribute("role", "status");
  field.setAttribute("aria-controls", id);
  field.setAttribute("aria-autocomplete", "list");
  box.setAttribute("role", "listbox");
  box.setAttribute("aria-label", "Link to");
  // A press here takes neither the focus from the writing nor closes a pop-up the writing is in.
  box.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); });
  box.addEventListener("mousedown", (e) => e.preventDefault());
  let all: Target[] | null = null, shown: Target[] = [], cur = 0, query = "", closed = false;
  const pick = (t: Target) => { close(); onPick(t); };
  const draw = () => {
    const q = fold(query);
    shown = (all ?? []).filter((t) => fold(t.name).includes(q)).sort((a, b) => Number(!fold(a.name).startsWith(q)) - Number(!fold(b.name).startsWith(q))).slice(0, MOST);
    cur = Math.min(cur, Math.max(0, shown.length - 1));
    box.replaceChildren(...shown.map((t, i) => {
      const b = document.createElement("button"), name = document.createElement("span"), kind = document.createElement("small");
      b.type = "button";
      b.id = `${id}-${i}`;
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", String(i === cur));
      name.textContent = t.name;
      name.dir = "auto";
      kind.textContent = KIND_NAME[t.kind];
      b.append(name, kind);
      b.addEventListener("click", () => pick(t));
      return b;
    }));
    if (!shown.length) box.textContent = all ? "Nothing by that name" : "Looking…";
    const t = shown[cur];
    if (t) field.setAttribute("aria-activedescendant", `${id}-${cur}`); else field.removeAttribute("aria-activedescendant");
    const words = t ? `Link to ${t.name}, ${KIND_NAME[t.kind]}. ${cur + 1} of ${shown.length}. Enter puts it in.` : all ? "Nothing by that name" : "";
    if (say.textContent !== words) say.textContent = words;
  };
  const close = () => {
    closed = true;
    box.remove();
    say.remove();
    for (const a of ["aria-controls", "aria-autocomplete", "aria-activedescendant"]) field.removeAttribute(a);
  };
  draw();
  document.body.append(box);
  // Inside the pop-up being written in, if any: what lies outside it isn't read out.
  (field.closest("dialog, [role=dialog]") ?? document.body).append(say);
  void targets().then((list) => { all = list; if (!closed) draw(); }, () => { all = []; if (!closed) draw(); });
  return {
    update(next, at) {
      if (next !== query) cur = 0;
      query = next;
      draw();
      const room = window.visualViewport?.height ?? window.innerHeight, up = at.bottom > room * 0.55;
      box.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - box.offsetWidth - 8))}px`;
      box.style.top = up ? "auto" : `${at.bottom + 4}px`;
      box.style.bottom = up ? `${window.innerHeight - at.top + 4}px` : "auto";
    },
    key(e) {
      if (e.key === "Escape") { close(); onDismiss(); }
      else if (!shown.length) return false;
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") { cur = (cur + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length; draw(); }
      else if (e.key === "Enter" || e.key === "Tab") pick(shown[cur]);
      else return false;
      return true;
    },
    close,
  };
}

/** `[[` in a text field marked `data-wiki` (highlight notes): what is picked is written as `[[Name]]`. */
export function watchLinkFields(): () => void {
  let menu: LinkMenu | null = null, field: HTMLTextAreaElement | null = null, dismissed = -1;
  const end = () => { menu?.close(); menu = null; field = null; };
  const check = (e: Event) => {
    const el = e.target;
    if (!(el instanceof HTMLTextAreaElement) || !el.hasAttribute("data-wiki")) return;
    const before = el.value.slice(0, el.selectionStart), m = OPENING.exec(before), from = m ? m.index : -1;
    if (!m || from === dismissed) { if (!m) dismissed = -1; return end(); }
    if (field !== el) end();
    field = el;
    menu ??= openLinkMenu(el, (t) => {
      void rememberLink(t, el.dataset.wiki!).catch(() => {});
      const name = linkName(t.name), rest = el.value.slice(el.selectionStart).replace(/^\]\]/, "");
      // Through the element's own setter, so that React sees the change as typing.
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, `${el.value.slice(0, from)}[[${name}]]${rest}`);
      el.setSelectionRange(from + name.length + 4, from + name.length + 4);
      menu = null;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.focus();
    }, () => { dismissed = from; menu = null; });
    const r = el.getBoundingClientRect();
    menu.update(m[1], { x: r.left, top: r.top, bottom: r.bottom });
  };
  const keys = (e: KeyboardEvent) => {
    if (menu && e.target === field && !e.isComposing && menu.key(e)) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  const left = (e: Event) => { if (e.target === field) end(); };
  document.addEventListener("input", check);
  window.addEventListener("keydown", keys, true);
  document.addEventListener("focusout", left);
  return () => {
    end();
    document.removeEventListener("input", check);
    window.removeEventListener("keydown", keys, true);
    document.removeEventListener("focusout", left);
  };
}
