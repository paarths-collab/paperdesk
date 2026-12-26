// A voice note: say something about a passage and it becomes the note on that highlight (one is made if there is
// none), or with nothing selected a few lines in the item's notepad. The words can be corrected before they are
// saved, and closing the sheet saves them too: nothing that was said is thrown away unless that is asked for.
import { useAiHold } from "../../lib/aiHold";
import { passageWords } from "../../lib/highlightWords";
import { useTyped } from "../typed";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { asWritten, join } from "../../lib/teach";
import type { Anchor } from "../kit";
import { useCommand, usePassageAction, useReader, type CommandArg } from "../reader";
import { Icon } from "../shared";
import { Sheet } from "../sheet";
import { unitsOf } from "../units";
import { useSay } from "./useSay";

interface About { n: number; anchor: Anchor | null; id?: string }

export function VoiceNote() {
  const r = useReader(), { api, setSheet } = r, [about, setAbout] = useState<About | null>(null), n = useRef(0);
  const open = (anchor: Anchor | null, id?: string) => {
    window.getSelection()?.removeAllRanges();
    api?.hideToolbar(); api?.closePopover();
    setAbout({ n: ++n.current, anchor, id });
    setSheet("saynote");
  };
  usePassageAction({ id: "voice-note", label: "Say a note", icon: "mic", title: "Say a note about these words", more: true, run: (anchor, h) => open(anchor, h?.id) }, 15);
  useCommand("voice-note", (arg: CommandArg) => {
    if (!api) return false;
    const range = arg.offset !== undefined && arg.end !== undefined ? api.rangeAt(arg.offset, arg.end) : null;
    open(range && api.anchorFrom(range));
    return true;
  });
  return about && r.sheet === "saynote" && api ? <Note key={about.n} about={about} /> : null;
}

function Note({ about: { anchor, id } }: { about: About }) {
  const r = useReader(), { doc, toast, panel, setSheet } = r, api = r.api!, [typing, setTyping] = useState(false);
  const words = anchor ? passageWords(anchor) : "";
  const [text, setText, forget] = useTyped(`${doc.id}:said:${anchor ? anchor.start : ""}`, "");
  const done = useRef(false), now = useRef(text);
  now.current = text;
  // (Also into `now`: the last words can arrive as the sheet is taken down, when nothing is drawn any more.)
  const say = useSay((words) => { now.current = join(now.current, words); setText(now.current); }, { lang: unitsOf(api).lang, hold: useAiHold(doc), docId: doc.id });

  const save = () => {
    const said = now.current.trim();
    if (done.current || !said || api.isDestroyed()) return;
    done.current = true;
    forget();
    if (anchor) {
      const h = (id ? api.get(id) : undefined) ?? api.highlights.find((x) => x._pos?.[0] === anchor.start && x._pos[1] === anchor.end);
      if (h) api.update(h.id, { note: h.note ? `${h.note}\n${said}` : said });
      else api.add(anchor, { note: said });
      toast("Note saved", false, { label: "Undo", run: () => { api.undo(); } });
    } else panel.clip(asWritten(said)).then(() => toast("Added to your notepad"), () => toast("Couldn’t add it to the notepad. It is kept in Recovery.", true));
  };
  const last = useRef(save);
  last.current = save;
  // Closed in whatever way: what was said is saved.
  useLayoutEffect(() => () => last.current(), []);
  // “Say a note” was what they pressed, so it listens straight away. (A moment later, when the sheet has settled.)
  const start = useRef(say.start);
  start.current = say.start;
  useEffect(() => {
    const t = setTimeout(() => start.current(), 60);
    return () => clearTimeout(t);
  }, []);

  const where = anchor ? "On the highlight" : "Goes into your notepad";
  return (
    <Sheet
      id="saynote" title="Say a note" className="say-sheet"
      lead={anchor ? <span className="say-about">“{words.length > 160 ? `${words.slice(0, 160)}…` : words}”</span> : where}
      footer={<>
        <button type="button" className="rx-btn is-quiet" onClick={() => { done.current = true; forget(); setSheet(null); }}>Throw away</button>
        <button type="button" className="rx-btn is-main" aria-disabled={say.busy || !text.trim()} onClick={() => { if (!say.busy && text.trim()) { save(); setSheet(null); } }}>Save note</button>
      </>}
    >
      <div className="say-note">
        {say.ui}
        {!say.busy && !say.asking && <button type="button" className="say-again" onClick={say.start}><Icon name="mic" />{text ? "Say more" : "Say it"}</button>}
        {(text || typing || !say.busy) && (
          <textarea className="rx-field" rows={4} aria-label="Your note" placeholder="Your words appear here. You can also write." value={text} dir="auto"
            onChange={(e) => setText(e.target.value)} onFocus={() => setTyping(true)} />
        )}
      </div>
    </Sheet>
  );
}
