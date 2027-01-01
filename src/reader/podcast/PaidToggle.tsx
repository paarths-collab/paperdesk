// The switch for the paid voice, with what it costs and where the words go. Shown only where the server has it.
import { Toggle } from "../sheet";
import { useReader } from "../reader";
import { usePaidLeave } from "./natural";

export function PaidToggle() {
  const r = useReader(), may = usePaidLeave();
  if (may === "no") return null;
  if (may === "selection") return <p className="rx-note">The natural voice is off, because your settings send only words you select. <a href="#/settings?section=privacy">Change this</a></p>;
  return (
    <Toggle name="Natural voice" icon="volume" on={!!r.settings.paidVoice} onChange={(paidVoice) => r.onSettings({ paidVoice })}
      about="Uses the paid voice, up to about 25 US cents per 10 minutes. The words are sent to OpenAI. The voice is made by AI, and may now and then say a word differently." />
  );
}
