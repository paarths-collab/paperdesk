// A catalogue's cover. Only shown once a book is opened: it comes through the server (or is a "data:" picture),
// so that the library's site isn't told who is looking.
import { useEffect, useState } from "react";
import { authFrom } from "../../lib/opds/client";
import { downloadFile } from "../../lib/opds/download";

export function BookCover({ src, from }: { src: string; from: string }) {
  const [url, setUrl] = useState(src.startsWith("data:") ? src : "");
  useEffect(() => {
    if (!src || src.startsWith("data:")) return setUrl(src);
    const stop = new AbortController();
    let made = "";
    downloadFile(src, { signal: stop.signal, auth: authFrom(src, from) }).then(({ bytes, type }) => {
      // Only a picture is shown; anything else is left out.
      if (stop.signal.aborted || !/^image\/(jpeg|png|gif|webp)$/.test(type)) return;
      made = URL.createObjectURL(new Blob([bytes], { type }));
      setUrl(made);
    }, () => { /* no cover */ });
    return () => { stop.abort(); if (made) URL.revokeObjectURL(made); };
  }, [src, from]);
  return url ? <img className="bk-cover" src={url} alt="" /> : null;
}
