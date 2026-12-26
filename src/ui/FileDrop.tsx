// Files can be dropped anywhere in the app's window: they are brought in on the Add screen.
import { useEffect, useState } from "react";
import { filesIn, handOver, NOTHING_THERE } from "./file-queue";
import { Icon } from "./icons";
import { hrefFor, navigate, parseHash } from "./router";
import { toast } from "./toast";
import "./files.css";

export function FileDrop() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    // A picture dragged out of the page counts as a file too, but it isn't one that comes in.
    let ours = false, leave: ReturnType<typeof setTimeout> | undefined;
    const files = (e: DragEvent) => !ours && !!e.dataTransfer && [...e.dataTransfer.types].includes("Files");
    const onStart = () => { ours = true; }, onEnd = () => { ours = false; };
    const onOver = (e: DragEvent) => {
      if (!files(e)) return;
      const taken = e.defaultPrevented;
      e.preventDefault();
      setOver(!taken); // a place of its own under the pointer shows that itself
      clearTimeout(leave);
      leave = setTimeout(() => setOver(false), 250); // these come many times a second until the drag leaves the window
    };
    const onDrop = (e: DragEvent) => {
      const mine = files(e) && !e.defaultPrevented;
      ours = false;
      setOver(false);
      if (!mine) return;
      e.preventDefault();
      void filesIn(e.dataTransfer!).then((list) => {
        if (!list.length) return toast(NOTHING_THERE, true);
        handOver(list);
        // On the Add screen itself nothing changes place, so what is being written there stays.
        if (parseHash(location.hash).name !== "add") navigate(hrefFor.add("file"));
      });
    };
    const on = [["dragstart", onStart], ["dragend", onEnd], ["dragover", onOver], ["drop", onDrop]] as const;
    on.forEach(([k, f]) => window.addEventListener(k, f as (e: Event) => void));
    return () => { clearTimeout(leave); on.forEach(([k, f]) => window.removeEventListener(k, f as (e: Event) => void)); };
  }, []);
  return over ? <div className="filedrop" aria-hidden="true"><p><Icon name="upload" />Drop to add to your library</p></div> : null;
}
