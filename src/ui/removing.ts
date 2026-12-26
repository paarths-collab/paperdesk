// What is said after an item was removed, or couldn't be: with the way back, or the way to more room, in the message.
import { isQuotaError } from "../lib/db";
import { removeDoc, restoreFromTrash } from "./deps";
import { errorCode, messageFor } from "./errors";
import { hrefFor, navigate } from "./router";
import { toast } from "./toast";

/** Removes an item; false (after saying why) when that didn't work. */
export async function removeItem(id: string): Promise<boolean> {
  try {
    await removeDoc(id);
  } catch (e) {
    const full = errorCode(e) === "quota" || isQuotaError(e);
    toast(`Couldn’t remove it. ${messageFor(e)}`, true, full ? { label: "Make room", run: () => navigate(hrefFor.settings("storage")) } : undefined);
    return false;
  }
  toast("Removed", false, { label: "Undo", run: () => { void restoreFromTrash("docs", id).then(() => toast("Back in your library"), (e) => toast(messageFor(e), true)); } });
  return true;
}
