// The list of keys and touch gestures, with the ones in force now. Only what works in this item is listed.
import { COMMANDS, GESTURES, command, gestureDoes, keyFor, keyLabel, type CommandGroup } from "../../lib/commands";
import { hrefFor } from "../../ui/router";
import { useReader } from "../reader";
import { Sheet } from "../sheet";
import "./nav.css";

const has = (query: string) => !!window.matchMedia?.(query).matches;
const GROUPS = [...new Set(COMMANDS.map((c) => c.group))];
/** A phone or tablet has gestures first, and keys only for those who have a keyboard with it. */
const byTouch = () => has("(pointer: coarse)");
/** What the list is called here, for its own title and for a menu that opens it. */
export const shortcutsName = () => (byTouch() ? { label: "Gestures and keys", icon: "hand" } : { label: "Keyboard shortcuts", icon: "keyboard" });

export function ShortcutsSheet() {
  const fingers = byTouch(), both = has("(any-pointer: coarse)");
  return (
    <Sheet id="shortcuts" title={shortcutsName().label} className="nv-keys">
      {fingers ? <><GestureList /><details className="nv-more"><summary>With a keyboard</summary><KeyList /></details></> : <><KeyList />{both && <GestureList />}</>}
      <p className="nv-note"><a href={hrefFor.settings("shortcuts")}>Change these in Settings</a></p>
    </Sheet>
  );
}

function List({ title, rows }: { title: string; rows: (readonly [does: string, how: string, about?: string])[] }) {
  if (!rows.length) return null;
  return (
    <section className="nv-keyset">
      <h3 className="nv-h">{title}</h3>
      <dl>{rows.map(([does, how, about]) => <div key={does}><dt>{does}{about && <small>{about}</small>}</dt><dd><kbd>{how}</kbd></dd></div>)}</dl>
    </section>
  );
}

function KeyList() {
  const { can, settings } = useReader(), colours = settings.colors.length;
  const extra: Partial<Record<CommandGroup, [string, string][]>> = {
    Marking: colours > 1 && settings.keys.digits !== "" ? [["Highlight in one of your colours", `1 – ${colours}`]] : [],
    Page: [["Close what is open", "Esc"], ["Jump to another item, note or screen", keyLabel("mod+k")]],
  };
  return (
    <div className="nv-keysets">
      {GROUPS.map((g) => (
        <List key={g} title={g} rows={[...COMMANDS.filter((c) => c.group === g && c.id !== "shortcuts" && can(c.id)).flatMap((c) => { const key = keyFor(c.id, settings.keys); return key ? [[c.label, keyLabel(key)] as const] : []; }), ...(extra[g] ?? [])]} />
      ))}
    </div>
  );
}

function GestureList() {
  const { can, settings } = useReader();
  const own = GESTURES.flatMap((g) => {
    const does = gestureDoes(g.id, settings.gestures);
    if (!does || !can(does)) return [];
    const steps = g.id.startsWith("swipe") && (does === "next" || does === "previous");
    return [[command(does).label, g.label, steps ? "While dynamic highlighting or listening is on" : undefined] as const];
  });
  return <List title="Touch" rows={[["Select words", "Press and hold"], ["Open a highlight", "Tap it"], ...own]} />;
}
