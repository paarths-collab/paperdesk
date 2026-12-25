// #/continue: straight on with what is being read. The shortcut "Continue reading" on the app's icon leads here.
import { useEffect } from "react";
import type { Doc } from "../lib/types";
import { listDocs } from "./deps";
import { statusOf } from "./library-logic";
import { hrefFor, navigate } from "./router";

/** The item opened last that isn't finished. */
export function toContinue(docs: Doc[]): Doc | undefined {
  return docs.reduce<Doc | undefined>((last, d) => (d.openedAt && !d.deleted && statusOf(d) !== "finished" && (!last || d.openedAt > last.openedAt) ? d : last), undefined);
}

export function Continue() {
  useEffect(() => {
    let live = true;
    const go = (d?: Doc) => { if (live) navigate(d ? hrefFor.read(d.id) : hrefFor.home(), { replace: true }); };
    listDocs().then((docs) => go(toContinue(docs)), () => go());
    return () => { live = false; };
  }, []);
  return <main className="wrap page" aria-busy="true" />;
}
