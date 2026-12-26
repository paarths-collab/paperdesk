// "Photos of a book’s pages" under Add: take or choose pictures, put them in order, and they are read on this device
// into one item.
import { useEffect, useState } from "react";
import { startReading } from "../../lib/ocr/job";
import type { OcrLang } from "../../lib/ocr/engine";
import { putMeta } from "../../lib/ocr/store";
import { Seg } from "../../reader/sheet";
import { saveDoc } from "../deps";
import { Icon } from "../icons";
import { hrefFor, navigate } from "../router";
import { addPhotos } from "./photos";
import { LANGS } from "./words";
import "../../reader/sheet.css";
import "./ocr.css";

interface Photo { id: number; file: File; url: string }
let seq = 0;

export function BookPhotos({ folder }: { folder: string }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [title, setTitle] = useState(""), [lang, setLang] = useState<OcrLang>("eng"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => () => { setPhotos((p) => { p.forEach((x) => URL.revokeObjectURL(x.url)); return []; }); }, []);
  const add = (files: File[]) => setPhotos((p) => [...p, ...files.map((file) => ({ id: ++seq, file, url: URL.createObjectURL(file) }))]);
  const move = (i: number, by: number) => setPhotos((p) => { const next = [...p]; [next[i], next[i + by]] = [next[i + by], next[i]]; return next; });
  const drop = (i: number) => setPhotos((p) => { URL.revokeObjectURL(p[i].url); return p.filter((_, k) => k !== i); });
  const read = async () => {
    setBusy(true);
    setError("");
    try {
      const doc = await saveDoc({ kind: "book", title: title.trim() || "Pages from a book", author: "", siteName: "Photos", url: "", sourceKey: "", html: "", text: "", words: 0, leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "photos", lang: lang === "hin" ? "hi" : "en", folderId: folder });
      await putMeta(doc.id, { pages: 0, lang, scans: [], wanted: [], read: [] });
      const pages = await addPhotos(doc.id, photos.map((p) => p.file));
      void startReading(doc.id, pages, lang);
      navigate(hrefFor.read(doc.id));
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "The pictures couldn’t be kept. There may be no room left on this device.");
      setBusy(false);
    }
  };
  return (
    <details className="ocr-photos">
      <summary><Icon name="upload" />Photos of a book’s pages</summary>
      <p>Paperdesk reads the words on this device. Nothing is sent anywhere. Lay the page flat, in good light.</p>
      <label className="btn ocr-file">{photos.length ? "Add more pictures" : "Take or choose pictures"}<input type="file" accept="image/*" multiple onChange={(e) => { add([...e.target.files ?? []]); e.target.value = ""; }} /></label>
      {photos.length > 0 && (
        <>
          <ol className="ocr-list">
            {photos.map((p, i) => (
              <li key={p.id}>
                <img src={p.url} alt={`Picture ${i + 1}: ${p.file.name}`} />
                <span>Page {i + 1}</span>
                <button type="button" className="btn" aria-label={`Move page ${i + 1} earlier`} disabled={!i} onClick={() => move(i, -1)}>↑</button>
                <button type="button" className="btn" aria-label={`Move page ${i + 1} later`} disabled={i === photos.length - 1} onClick={() => move(i, 1)}>↓</button>
                <button type="button" className="btn" aria-label={`Remove page ${i + 1}`} onClick={() => drop(i)}>×</button>
              </li>
            ))}
          </ol>
          <label className="ocr-title">Name<input value={title} placeholder="Chapter 3, my paperback" onChange={(e) => setTitle(e.target.value)} /></label>
          <Seg name="Language of the pages" value={lang} options={LANGS} onPick={setLang} />
          <button type="button" className="btn primary" disabled={busy} onClick={() => void read()}>{busy ? "Keeping the pictures…" : "Read the pages"}</button>
          {error && <p className="rx-error" role="alert">{error}</p>}
        </>
      )}
      <p className="ocr-tip">Your phone can copy the words itself: hold a finger on them in a photo (Live Text on iPhone, Google Lens on Android), copy, and paste the text instead. <a href={hrefFor.add("paste", folder)}>Paste text</a></p>
    </details>
  );
}
