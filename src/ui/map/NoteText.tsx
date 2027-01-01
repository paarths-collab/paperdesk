// A highlight's note as it is shown in lists: `[[Name]]` in it is a link to the thing, under the name it has now.
import { Fragment } from "react";
import { readLinks, WIKI, type Links } from "../../lib/conceptStore";
import { useLive } from "../../lib/useLive";
import { linkHref } from "./hrefs";

export function NoteText({ text, id }: { text: string; id: string }) {
  const links = useLive<Links | null>(() => (text.includes("[[") ? readLinks() : null), [text.includes("[[")], null);
  if (!links) return <>{text}</>;
  return <>{text.split(WIKI).map((part, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
    const to = links.find(part, id);
    return to ? <a key={i} className="wiki-link" href={linkHref(to)}>{to.name}</a> : <Fragment key={i}>[[{part}]]</Fragment>;
  })}</>;
}
