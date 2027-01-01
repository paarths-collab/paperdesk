// What came of adding something: found, already there, or why not.
import { PROTECTED } from "../lib/import/protected";
import type { Doc } from "../lib/types";
import { otherLang } from "./common";
import { hrefFor } from "./router";

export type Status = { text: string; err?: boolean; twin?: Doc; more?: string; href?: string } | null;

const FRESH = " To add a fresh copy, remove it from the library first; its highlights and notes are kept.";

export function StatusLine({ status, id }: { status: Status; id?: string }) {
  return (
    <div className={`status${status?.err ? " err" : ""}`} role="status" id={id}>
      {status?.twin ? (
        <>Already in your library: “<span lang={otherLang(status.twin.lang)}>{status.twin.title}</span>”. <a href={hrefFor.read(status.twin.id)}>Open it</a>.{status.more ?? FRESH}</>
      ) : <>{status?.text}{status?.href && <> <a href={status.href} target="_blank" rel="noopener noreferrer">Open the free copy</a>.</>}{status?.text === PROTECTED && <> <a className="btn sm" href={hrefFor.bring()}>Bring highlights</a></>}</>}
    </div>
  );
}
