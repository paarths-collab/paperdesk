// One line on an item's page: what of it is here without a connection. Its words always are.
import { useMemo } from "react";
import type { Doc } from "../lib/types";
import { keepOffline, usePicturePause } from "../lib/pictureKeeper";
import { itemOffline, picturesOf } from "../lib/pictures";
import { useLive } from "./deps";
import { messageFor } from "./errors";
import { toast } from "./toast";

export function ItemOffline({ doc }: { doc: Doc }) {
  const all = useMemo(() => picturesOf(doc), [doc]);
  const now = useLive(() => itemOffline(doc.id, all).catch(() => null), [doc.id, all], null);
  // Data saving and the switch only hold back what nobody asked for.
  const pause = usePicturePause(now?.todo === "asked");
  if (!all.length) return <>Ready</>;
  if (!now) return <>Text ready</>;
  const left = all.length - now.here;
  if (!left) return <>Ready, with pictures</>;
  if (pause === "unsupported" || pause === "no-server") return <>Text ready, pictures need a connection</>;
  if (now.todo && !pause && !now.later) return <>Getting pictures, {now.here} of {all.length}</>;
  if (now.todo && (pause === "offline" || pause === "signed-out")) return <>Text ready, pictures follow when you’re connected</>;
  // Some couldn't be had: for good, or until their site is asked again.
  const missed = left === now.not || (!!now.later && !pause);
  const keep = () => void keepOffline(doc.id).catch((e) => toast(messageFor(e), true));
  return <>
    {missed ? `Ready, except for ${left} ${left === 1 ? "picture" : "pictures"}` : "Text ready"}
    {pause !== "offline" && <> · <button type="button" className="linkish" onClick={keep}>{missed ? "Try again" : `Keep ${left === 1 ? "the picture" : "the pictures"} too`}</button></>}
  </>;
}
