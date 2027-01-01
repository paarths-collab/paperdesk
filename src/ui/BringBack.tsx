// On the page of an item that was removed: the way back, when it is still in Trash.
import { useLive } from "../lib/useLive";
import { inTrash, restoreFromTrash } from "../lib/trash";
import { messageFor } from "./errors";
import { toast } from "./toast";

/** Whether this item lies in Trash and can come back. */
export const useInTrash = (docId: string): boolean => useLive(() => inTrash(docId).catch(() => false), [docId], false);

export function BringBack({ docId, className = "btn primary" }: { docId: string; className?: string }) {
  // The page reads the library itself, so it shows the item as soon as it is back.
  return <button type="button" className={className} onClick={() => void restoreFromTrash("docs", docId).then(() => toast("Back in your library"), (e) => toast(messageFor(e), true))}>Bring it back</button>;
}
