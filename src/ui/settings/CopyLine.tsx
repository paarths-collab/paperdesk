import { Icon } from "../icons";
import { toast } from "../toast";

export const copy = (text: string, what: string) =>
  void (navigator.clipboard?.writeText(text).then(() => toast(`${what} copied`), () => toast("Copy blocked by the browser")) ?? toast("Copy blocked by the browser"));

/** Something to paste elsewhere, with a button that copies it. */
export function CopyLine({ text, what }: { text: string; what: string }) {
  return <span className="cap-copy"><code>{text}</code><button type="button" className="btn sm" aria-label={`Copy the ${what.toLowerCase()}`} onClick={() => copy(text, what)}><Icon name="copy" />Copy</button></span>;
}
