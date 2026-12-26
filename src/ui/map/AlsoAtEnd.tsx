// "Also in your library" at the end of a text: looked for only once the end comes near the screen, so that opening and
// reading cost nothing.
import { useEffect, useRef, useState } from "react";
import { Also } from "./Also";

export function AlsoAtEnd({ docId }: { docId: string }) {
  const [near, setNear] = useState(false), mark = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || near) return;
    const watch = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setNear(true); }, { rootMargin: "400px" });
    watch.observe(mark.current!);
    return () => watch.disconnect();
  }, [near]);
  return <div ref={mark}>{near && <Also docId={docId} />}</div>;
}
