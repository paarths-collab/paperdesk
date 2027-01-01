// The link inside a note: an inline piece that holds the id of what it leads to, and shows its name as it is now.
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useEffect } from "react";
import { db } from "../../lib/db";
import { useLive } from "../../lib/useLive";
import { linkHref } from "./hrefs";
import "./also.css";

async function nameNow(kind: string, id: string): Promise<string> {
  if (kind === "item") { const d = await db().docs.get(id); return d && !d.deleted ? d.title : ""; }
  if (kind === "note") { const n = await db().notes.get(id); return n && !n.deleted ? n.title : ""; }
  const edit = await db().kept.get(`library:concepts:edit:${id}`);
  return (edit && !edit.deleted && (edit.data as { name?: string }).name) || "";
}

function WikiView({ node, editor, getPos }: NodeViewProps) {
  const { kind, id, name } = node.attrs as { kind: string; id: string; name: string };
  const now = useLive(() => nameNow(kind, id).catch(() => ""), [kind, id], "");
  // After a rename the note takes the new name along, quietly: it is saved with the next thing typed, not by looking.
  useEffect(() => {
    const clean = now.replace(/[[\]\n]/g, " ").trim(), at = typeof getPos === "function" ? getPos() : undefined;
    if (!clean || clean === name || typeof at !== "number") return;
    editor.view.dispatch(editor.state.tr.setNodeAttribute(at, "name", clean).setMeta("addToHistory", false).setMeta("preventUpdate", true));
  }, [now]); // eslint-disable-line react-hooks/exhaustive-deps
  return <NodeViewWrapper as="span" contentEditable={false}><a className="wiki-link" href={linkHref({ kind, id })}>{now || name}</a></NodeViewWrapper>;
}

const data = (name: string) => ({ default: "", parseHTML: (el: HTMLElement) => el.getAttribute(`data-${name}`) ?? "", renderHTML: (a: Record<string, unknown>) => ({ [`data-${name}`]: String(a[name] ?? "") }) });

export const WikiLink = Node.create({
  name: "wikiLink",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes() { return { kind: data("kind"), id: data("id"), name: data("name") }; },
  parseHTML() { return [{ tag: "span[data-wiki-link]" }]; },
  renderHTML({ HTMLAttributes, node }) { return ["span", mergeAttributes(HTMLAttributes, { "data-wiki-link": "" }), node.attrs.name || ""]; },
  renderText({ node }) { return `[[${node.attrs.name}]]`; },
  addNodeView() { return ReactNodeViewRenderer(WikiView, { as: "span" }); },
});
