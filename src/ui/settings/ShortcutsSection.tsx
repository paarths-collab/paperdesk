// Settings → Reading → the same name as in the reader: the reader's keys and its four touch gestures, for the few who want
// other ones. Everything is folded away until it is asked for.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { COMMANDS, GESTURES, clashFor, command, gestureDoes, keyFor, keyLabel, pressed, type Command, type CommandId, type GestureId } from "../../lib/commands";
import type { Settings } from "../../lib/types";
import { saveSettings } from "../common";
import { parseHash } from "../router";
import { refusal, swapKeys, usualKey, withKey, type OwnKeys } from "./keys";
import { Row, Section, Switch } from "./parts";
import "./shortcuts.css";

const GROUPS = [...new Set(COMMANDS.map((c) => c.group))];
const saveKeys = (keys: OwnKeys) => saveSettings({ keys });

export function ShortcutsSection({ settings }: { settings: Settings }) {
  const fingers = !!window.matchMedia?.("(pointer: coarse)").matches;
  // The link in the reader's own list leads here: the part it was about is open then.
  const [asked] = useState(() => parseHash(location.hash).params.get("section") === "shortcuts");
  const keys = <Fold key="keys" title="Keyboard shortcuts" open={asked && !fingers}><Keys own={settings.keys} fingers={fingers} /></Fold>;
  const gestures = <Fold key="gestures" title="Touch gestures" open={asked && fingers}><Gestures own={settings.gestures} /></Fold>;
  return (
    <Section id="shortcuts" title={fingers ? "Gestures and keys" : "Keyboard shortcuts"} lead="What keys and touches do while you read. You can leave these as they are.">
      {fingers ? [gestures, keys] : [keys, gestures]}
    </Section>
  );
}

function Fold({ title, open, children }: { title: string; open: boolean; children: React.ReactNode }) {
  const [on, setOn] = useState(open);
  return <details className="adv" open={on} onToggle={(e) => setOn(e.currentTarget.open)}><summary>{title}</summary>{on && children}</details>;
}

// ── Keys ──

function Keys({ own, fingers }: { own: OwnKeys; fingers: boolean }) {
  const [editing, setEditing] = useState<CommandId | "">("");
  return (
    <div className="sk">
      <p className="lead-s muted">{fingers && "For a keyboard connected to this device. "}Press a key’s button, then the new key.</p>
      {GROUPS.map((g) => (
        <section key={g}>
          <h3>{g}</h3>
          {COMMANDS.filter((c) => c.group === g).map((c) => <KeyRow key={c.id} command={c} own={own} editing={editing === c.id} onEdit={(on) => setEditing(on ? c.id : "")} />)}
          {g === "Marking" && <Numbers own={own} />}
        </section>
      ))}
      <AllUsual what="All keys are" own={own} save={saveKeys} />
      <p className="lead-s muted">On every screen, <kbd>{keyLabel("mod+k")}</kbd> opens a small window to jump to an item, note or screen.</p>
    </div>
  );
}

/** The number keys pick a colour by its place in the person's list. They can't be changed, only switched off. */
function Numbers({ own }: { own: OwnKeys }) {
  const on = own.digits !== "", name = "Highlight in one of your colours, keys 1 to 6";
  const set = () => { const { digits: _, ...rest } = own; void saveKeys(on ? { ...own, digits: "" } : rest); };
  return (
    <div className="sk-row">
      <span className="sk-name">{name}</span>
      <Switch name={name} on={on} onChange={set} />
    </div>
  );
}

function KeyRow({ command: c, own, editing, onEdit }: { command: Command; own: OwnKeys; editing: boolean; onEdit(on: boolean): void }) {
  const key = keyFor(c.id, own), usual = c.key, button = useRef<HTMLButtonElement>(null);
  const [said, setSaid] = useState(""), [clash, setClash] = useState<{ press: string; other: Command } | null>(null);
  useEffect(() => { if (!editing) { setSaid(""); setClash(null); } }, [editing]);

  const done = (keys?: OwnKeys) => { onEdit(false); button.current?.focus(); if (keys) void saveKeys(keys); };
  const onKey = (e: KeyboardEvent) => {
    // Tab always goes on to the next thing, so nobody gets stuck here.
    if (!editing || clash) return;
    if (e.key === "Tab") { onEdit(false); return; }
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") return done();
    if (e.key === "Backspace" || e.key === "Delete") return done(withKey(own, c.id, ""));
    const press = pressed(e.nativeEvent), no = press && refusal(press);
    if (!press || e.repeat) return;
    if (no) { setSaid(no); return; }
    const other = clashFor(c.id, press, own);
    if (other) { setSaid(""); setClash({ press, other }); return; }
    done(press === key ? undefined : withKey(own, c.id, press));
  };
  return (
    <div className={`sk-row${editing ? " is-on" : ""}`}>
      <span className="sk-name">{c.label}</span>
      <span className="sk-acts">
        {key !== usual && !editing && <button type="button" className="btn ghost sm" aria-label={`${c.label}: back to ${usual ? keyLabel(usual) : "no key"}`} onClick={() => void saveKeys(usualKey(own, c.id))}>{usual ? `Back to ${keyLabel(usual)}` : "Back to no key"}</button>}
        <button
          ref={button} type="button" className="sk-key" aria-label={editing ? `Press the new key for ${c.label}` : `${c.label}: ${key ? keyLabel(key) : "no key"}. Change it`}
          // Not every browser gives a pressed button the focus, and the keys are heard here.
          onClick={() => { onEdit(!editing); button.current?.focus(); }} onKeyDown={onKey} onBlur={() => { if (!clash) onEdit(false); }}
        >
          {editing ? (clash ? keyLabel(clash.press) : "Press a key…") : key ? keyLabel(key) : "No key"}
        </button>
      </span>
      {editing && (
        <div className="sk-say" role="status">
          {clash ? (
            <>
              <p>{keyLabel(clash.press)} already means “{clash.other.label}”.{!key && " That one would have no key then."}</p>
              <button type="button" className="btn primary sm" autoFocus onClick={() => done(swapKeys(own, c.id, clash.other.id, clash.press))}>{key ? "Swap the two keys" : "Use it here"}</button>
              <button type="button" className="btn ghost sm" onClick={() => { setClash(null); button.current?.focus(); }}>Choose another</button>
              <button type="button" className="btn ghost sm" onClick={() => done()}>Cancel</button>
            </>
          ) : <p className={said ? "" : "muted"}>{said || (key ? "Esc cancels. Backspace leaves it without a key." : "Esc cancels.")}</p>}
        </div>
      )}
    </div>
  );
}

/** Everything back to usual, with a way to change one's mind. */
function AllUsual({ what, own, save }: { what: string; own: OwnKeys; save(map: OwnKeys): unknown }) {
  const [before, setBefore] = useState<OwnKeys | null>(null), changed = Object.keys(own).length > 0;
  useEffect(() => { if (changed) setBefore(null); }, [changed]);
  if (!changed && !before) return null;
  return (
    <p className="sk-all" role="status">
      {changed ? <button type="button" className="btn sm" onClick={() => { setBefore(own); void save({}); }}>Put all back to usual</button>
        : <>{what} back to usual. <button type="button" className="btn ghost sm" onClick={() => { void save(before!); setBefore(null); }}>Undo</button></>}
    </p>
  );
}

// ── Touch gestures ──

const TOUCH = COMMANDS.filter((c) => c.touch);
function Gestures({ own }: { own: OwnKeys }) {
  const saveOne = (id: GestureId, does: string) => {
    const usual = GESTURES.find((g) => g.id === id)!.does, { [id]: _, ...rest } = own;
    void saveSettings({ gestures: does === usual ? rest : { ...rest, [id]: does } });
  };
  return (
    <div className="sk">
      <p className="lead-s muted">On a phone or tablet, on the words you are reading. Scrolling, zooming and selecting words work as always.</p>
      {GESTURES.map((g) => {
        const does = gestureDoes(g.id, own), steps = g.id.startsWith("swipe") && (does === "next" || does === "previous");
        return (
          <Row key={g.id} name={g.label} about={steps && "While dynamic highlighting or listening is on. Otherwise a swipe does nothing."}>
            <div className="field">
              <select aria-label={g.label} value={does} onChange={(e) => saveOne(g.id, e.target.value)}>
                <option value="">Nothing</option>
                {TOUCH.map((c) => <option key={c.id} value={c.id}>{command(c.id).label}</option>)}
              </select>
            </div>
          </Row>
        );
      })}
      <AllUsual what="All gestures are" own={own} save={(gestures) => saveSettings({ gestures })} />
    </div>
  );
}
