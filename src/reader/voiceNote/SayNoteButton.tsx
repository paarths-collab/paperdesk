// “Say a note” in the notepad tab. (A file of its own, so that the notepad doesn't bring the recorder with it.)
import { useReaderIfAny } from "../reader";
import { Icon } from "../shared";

export function SayNoteButton() {
  const r = useReaderIfAny();
  if (!r?.can("voice-note")) return null;
  return <button type="button" className="kit-btn rp-say" title="Say a note and have it written down" onClick={() => { window.getSelection()?.removeAllRanges(); r.run("voice-note"); }}><Icon name="mic" />Say a note</button>;
}
