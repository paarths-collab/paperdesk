// The button that opens "Take it with you". The sheet and everything that writes the files load on the press.
import { lazy, Suspense, useRef, useState, type ReactNode } from "react";
import type { Scope } from "../../lib/export/base";
import type { TargetId } from "../../lib/export/targets";

const Sheet = lazy(() => import("./Sheet"));

export function TakeButton({ scope, to, className = "btn", children = "Take it with you" }: { scope: Scope; className?: string; children?: ReactNode; to?: TargetId }) {
  const [open, setOpen] = useState<Scope | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={button} type="button" className={className} aria-haspopup="dialog" onClick={() => setOpen(scope)}>{children}</button>
      {open && <Suspense fallback={null}><Sheet scope={open} to={to} onClose={() => { setOpen(null); button.current?.focus(); }} /></Suspense>}
    </>
  );
}
