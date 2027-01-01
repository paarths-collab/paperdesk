// The chips above the list of highlights: what the colours stand for, then the tags. Only what is in use, with how many.
import { useState } from "react";
import { swatch } from "./Item";
import type { Kind, Tag } from "./list";

interface Props {
  all: number;
  kinds: Kind[];
  kind?: Kind;
  onKind(key: string): void;
  tags: Tag[];
  tag?: string;
  onTag(name: string): void;
}
/** The tags used most are in sight, the others one tap away. */
const FEW_TAGS = 4;
/** With one kind of highlight there is nothing to choose, unless picking it leads somewhere: a summary, cards, help. */
const leads = ([k]: Kind[]) => k?.does === "important" || k?.does === "new" || k?.does === "word" || k?.does === "confusing" || k?.does === "action";

export function Filters({ all, kinds, kind, onKind, tags, tag, onTag }: Props) {
  const choose = kinds.length > 1 || leads(kinds), [allTags, setAllTags] = useState(false);
  const some = allTags || tags.length <= FEW_TAGS + 1 ? tags : tags.filter((t, i) => i < FEW_TAGS || t.name === tag);
  if (!choose && !tags.length) return null;
  return (
    <div className="hl-chips is-filters">
      {choose && (
        <div role="group" aria-label="Show">
          <button type="button" aria-pressed={!kind} onClick={() => onKind("")}>All <small>{all}</small></button>
          {kinds.map((k) => (
            <button key={k.key} type="button" aria-pressed={k === kind} onClick={() => onKind(k === kind ? "" : k.key)}>
              {k.colors.slice(0, 3).map((c) => <i key={c} style={swatch(c)} aria-hidden="true" />)}{k.label} <small>{k.count}</small>
            </button>
          ))}
        </div>
      )}
      {tags.length > 0 && (
        <div role="group" aria-label="With the tag">
          {some.map((t) => <button key={t.name} type="button" aria-pressed={t.name === tag} onClick={() => onTag(t.name === tag ? "" : t.name)}>#{t.name} <small>{t.count}</small></button>)}
          {some.length < tags.length && <button type="button" onClick={() => setAllTags(true)}>All {tags.length} tags</button>}
        </div>
      )}
    </div>
  );
}
