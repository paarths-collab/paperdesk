// The bare window both views are drawn in. At the top: where you are, how long it still takes, help and ×, and a
// thin line for how far you are. Below that, only what is being read.
import type { ReactNode } from "react";
import { Icon } from "../shared";
import { Full } from "../sheet";
import { useOther, useStill } from "./hooks";
import type { Where } from "./where";
import "./full.css";

export function Frame({ id, title, where, className = "", onKey, children }: { id: "sentence" | "speed"; title: string; where: Where; className?: string; onKey(e: React.KeyboardEvent): boolean; children: ReactNode }) {
  const help = useOther("rescue", "Help isn’t available here.");
  useStill();
  return (
    <Full id={id} title={title} className={`fw ${className}`} onKey={onKey} tools={<>
      <p className="fw-where"><b>{where.name}</b><span>{where.left}</span></p>
      {help.there && <button type="button" className="rx-x" title="Reading help" aria-label="Reading help" aria-haspopup="dialog" onClick={() => help.ask()}><Icon name="help" /></button>}
    </>}>
      <div className="fw-line" aria-hidden="true"><i style={{ transform: `scaleX(${where.share.toFixed(4)})` }} /></div>
      {children}
    </Full>
  );
}
