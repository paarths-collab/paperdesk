// A letter's pictures stay at the sender's site until the person asks for them, because loading one tells the sender
// that the letter was opened. Only the picture's address is set, never the text.
import { useEffect, useState } from "react";
import { getKept, keep } from "../../lib/study";
import { alwaysPictures, getSender } from "../../lib/mail/senders";
import { useReader } from "../reader";

const PICTURES = 'img[data-asset^="letter:"]';
const addressOf = (img: Element) => { try { const u = decodeURIComponent(img.getAttribute("data-asset")!.slice(7)); return /^https?:\/\//i.test(u) ? u.replace(/^http:/i, "https:") : ""; } catch { return ""; } };

export function LetterPictures() {
  const r = useReader();
  const { doc, root, api } = r;
  const [show, setShow] = useState<boolean | null>(null);
  const letter = doc.extractor === "mail";

  useEffect(() => {
    if (!letter) return;
    let live = true;
    void (async () => {
      const kept = (await getKept<{ sender?: string; show?: boolean }>(doc.id, "letter"))?.data;
      const sender = kept?.sender ? await getSender(kept.sender) : undefined;
      if (live) setShow(!!(kept?.show || sender?.pictures));
    })();
    return () => { live = false; };
  }, [doc.id, letter]);

  useEffect(() => {
    if (!letter || !root || !api || show === null) return;
    const pictures = [...root.querySelectorAll<HTMLImageElement>(PICTURES)];
    if (!pictures.length) return;
    if (show) {
      const back = api.holdPlace();
      for (const img of pictures) { const src = addressOf(img); if (src && img.getAttribute("src") !== src) img.src = src; }
      back();
      return;
    }
    const allow = async (always: boolean) => {
      const kept = (await getKept<Record<string, unknown>>(doc.id, "letter"))?.data;
      await keep(doc.id, "letter", "", { ...kept, show: true });
      if (always && typeof kept?.sender === "string") await alwaysPictures(kept.sender);
      setShow(true);
    };
    r.offer({
      id: "letter-pictures", icon: "eye", priority: 1,
      text: "Show this letter’s pictures?", detail: "Pictures tell the sender that you opened it.",
      actions: [{ label: "Show", run: () => void allow(false) }, { label: "Always for this sender", run: () => void allow(true) }],
    });
    return () => r.withdraw("letter-pictures");
  }, [letter, root, api, show, doc.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}
