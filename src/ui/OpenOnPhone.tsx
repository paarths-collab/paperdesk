// On a computer: the item's address as a code a phone's camera reads. Drawn here; nothing is sent anywhere.
import { useState } from "react";
import { syncChoice } from "../lib/autoSync";
import { qr, qrPath } from "../lib/qr";
import type { Doc } from "../lib/types";
import { isLocalReader } from "../lib/workspace";
import { Icon } from "./icons";

export default function OpenOnPhone({ doc }: { doc: Doc }) {
  const [open, setOpen] = useState(false);
  // With sync the phone has the item too and can open it where it is read. Without, only its web page will do.
  const synced = !isLocalReader() && syncChoice() === true;
  const address = synced ? `${location.origin}/#/read/${encodeURIComponent(doc.id)}` : doc.url;
  const code = open && address ? qr(address) : null;
  const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  if (!address || touch) return null;
  return (
    <>
      <button className="btn wide" type="button" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="share" />Open on my phone</button>
      {open && (code ? (
        <figure style={{ margin: "8px 0", textAlign: "center" }}>
          <svg viewBox={`0 0 ${code.length + 8} ${code.length + 8}`} width="200" height="200" role="img" aria-label={`Code for ${address}`} shapeRendering="crispEdges">
            {/* Black on white in every look: cameras expect it. */}
            <rect width="100%" height="100%" fill="#fff" /><path d={qrPath(code)} fill="#000" />
          </svg>
          <figcaption className="muted small">Point your phone’s camera at it. {synced ? "It opens this item in Paperdesk." : "It opens this item’s web page."}</figcaption>
        </figure>
      ) : <p className="muted small">This address is too long for a code.</p>)}
    </>
  );
}
