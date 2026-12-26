// A small Tab trap for modal dialogs: Tab and Shift+Tab stay inside the dialog. (Each dialog already
// moves focus in when it opens and puts it back where it was when it closes.)
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export function trapTab(box: HTMLElement | null, e: { key: string; shiftKey: boolean; preventDefault(): void }) {
  if (e.key !== "Tab" || !box) return;
  const items = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.hidden && !el.closest("[hidden], [aria-hidden='true'], details:not([open]) > :not(summary)"));
  if (!items.length) { e.preventDefault(); box.focus?.(); return; }
  const first = items[0], last = items[items.length - 1], at = document.activeElement;
  if (!at || !box.contains(at)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
  else if (e.shiftKey && at === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
}

/** A menu is about to go. If the keyboard is in it, it goes back to the button that opened it (the first one in `box`),
 *  so that it isn't lost, and so that a dialog opened next knows where to give it back to. */
export function backToOpener(box: Element | null | undefined) {
  if (box?.contains(document.activeElement)) box.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
}

// Menus (role="menu"): focus goes to the first item when one opens, and the arrow keys, Home and End move between items.
const ITEMS = '[role="menuitem"]:not([disabled])';
export const focusMenu = (el: HTMLElement | null) => { el?.querySelector<HTMLElement>(ITEMS)?.focus(); };
export function menuKeyDown(e: { key: string; currentTarget: HTMLElement; preventDefault(): void }) {
  const items = [...e.currentTarget.querySelectorAll<HTMLElement>(ITEMS)];
  if (!items.length) return;
  const i = items.indexOf(document.activeElement as HTMLElement);
  let j = -1;
  if (e.key === "ArrowDown") j = (i + 1) % items.length;
  else if (e.key === "ArrowUp") j = (i - 1 + items.length) % items.length;
  else if (e.key === "Home") j = 0;
  else if (e.key === "End") j = items.length - 1;
  if (j < 0) return;
  e.preventDefault();
  items[j].focus();
}
