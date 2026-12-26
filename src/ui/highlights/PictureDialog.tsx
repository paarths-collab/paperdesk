// "Share as a picture": how it will look, three choices, then the system's share sheet or a download. Nothing is
// sent anywhere by Paperdesk.
import { passageWords } from "../../lib/highlightWords";
import { useEffect, useRef, useState } from "react";
import { canonColor } from "../../lib/palette";
import { VIEW_TONES } from "../../reader/appearance";
import { FONT_STACKS, TYPEFACES } from "../../reader/typefaces";
import { getDoc } from "../deps";
import { downloadBlob } from "../download";
import { messageFor } from "../errors";
import { Dialog } from "../Folders";
import { Icon } from "../icons";
import { toast } from "../toast";
import type { HlRow } from "./model";
import { draw, isLong, measureWith, type Shape } from "./picture";
import "./highlights.css";

const FACES = ["sourceserif", "literata", "spectral", "fraunces", "sans", "atkinson", "lexend", "dyslexic"];
const NAMES: Record<string, string> = { sourceserif: "Source Serif", literata: "Literata", spectral: "Spectral", fraunces: "Fraunces", sans: "Inter", atkinson: "Atkinson Hyperlegible", lexend: "Lexend", dyslexic: "OpenDyslexic" };
/** The app's page colours: [id, background, ink, name]. */
const PAGES = [...VIEW_TONES.studio.light, ...VIEW_TONES.studio.eyesafe, ...VIEW_TONES.studio.dark];
type Long = "smaller" | "cut";

export default function PictureDialog({ row, onClose }: { row: HlRow; onClose(): void }) {
  const [shape, setShape] = useState<Shape>("square"), [long, setLong] = useState<Long>("smaller"), [face, setFace] = useState("sourceserif");
  const [page, setPage] = useState("cream"), [author, setAuthor] = useState<string | null>(row.docGone ? "" : null), [ready, setReady] = useState(""), [longText, setLongText] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const title = row.docGone ? "" : row.title;
  useEffect(() => { if (!row.docGone) void getDoc(row.h.docId).then((d) => setAuthor(d?.author || d?.siteName || ""), () => setAuthor("")); }, [row]);

  // The typeface is fetched (only the letters that are needed) before anything is drawn with it.
  const words = `${row.h.text} ${title} ${author ?? ""}`;
  useEffect(() => {
    let live = true;
    setReady("");
    const family = `"${TYPEFACES[face]}"`;
    void Promise.all(["400", "700"].map((w) => document.fonts?.load(`${w} 40px ${family}`, words))).catch(() => []).then(() => { if (live) setReady(face); });
    return () => { live = false; };
  }, [face, words]);

  useEffect(() => {
    const el = canvas.current;
    if (!el || ready !== face || author === null) return;
    const [, bg, ink] = PAGES.find((p) => p[0] === page)!;
    const mark = getComputedStyle(el).getPropertyValue(`--sw-${canonColor(row.h.color)}`).trim() || ink;
    draw(el, { text: passageWords(row.h), title, author, shape, long, font: FONT_STACKS[face], bg, ink, mark });
    const ctx = el.getContext("2d");
    setLongText(!!ctx && isLong(passageWords(row.h), shape, measureWith(ctx, FONT_STACKS[face])));
  }, [row, title, author, shape, long, face, page, ready]);

  const done = ready === face && author !== null;
  const picture = () => new Promise<File>((yes, no) => canvas.current!.toBlob((b) => (b ? yes(new File([b], "quote.png", { type: "image/png" })) : no(new Error("The picture couldn’t be made."))), "image/png"));
  const canShare = typeof navigator.canShare === "function" && navigator.canShare({ files: [new File([], "quote.png", { type: "image/png" })] });
  const give = async (share: boolean) => {
    try {
      const file = await picture();
      if (share) await navigator.share({ files: [file] });
      else { downloadBlob(file, file.name); toast("Picture saved"); }
    } catch (e) { if ((e as Error)?.name !== "AbortError") toast(`That didn’t work. ${messageFor(e)}`, true); }
  };

  return (
    <Dialog title="Share as a picture" onClose={onClose} foot={<>
      <button type="button" className="btn ghost" onClick={onClose}>Close</button>
      <button type="button" className={`btn${canShare ? "" : " primary"}`} disabled={!done} onClick={() => void give(false)}><Icon name="download" />Download</button>
      {canShare && <button type="button" className="btn primary" disabled={!done} onClick={() => void give(true)}><Icon name="share" />Share</button>}
    </>}>
      <canvas ref={canvas} className="pic-view" role="img" aria-label={`A picture of: ${passageWords(row.h).slice(0, 200)}${title ? `, from ${title}` : ""}`} />
      <div className="pic-choices">
        <div className="seg" role="group" aria-label="Shape">
          {(["square", "tall"] as const).map((s) => <button key={s} type="button" aria-pressed={shape === s} onClick={() => setShape(s)}>{s === "square" ? "Square" : "Tall"}</button>)}
        </div>
        <div className="pic-pages" role="group" aria-label="Page colour">
          {PAGES.map(([id, bg, ink, name]) => <button key={id} type="button" aria-label={name} title={name} aria-pressed={page === id} style={{ background: bg, color: ink }} onClick={() => setPage(id)}>Aa</button>)}
        </div>
        <label className="field">Typeface
          <select value={face} onChange={(e) => setFace(e.target.value)}>{FACES.map((f) => <option key={f} value={f}>{NAMES[f]}</option>)}</select>
        </label>
        {longText && (
          <div className="pic-long">
            <span>It’s a long passage</span>
            <div className="seg" role="group" aria-label="Long passage">
              <button type="button" aria-pressed={long === "smaller"} onClick={() => setLong("smaller")}>Smaller letters</button>
              <button type="button" aria-pressed={long === "cut"} onClick={() => setLong("cut")}>Cut with …</button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
