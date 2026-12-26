// The switch for the paid voice, with what it costs and where the words go. Shown only where the server has it.
import { Toggle } from "../sheet";
import { useReader } from "../reader";
import { useMaySpeak } from "./natural";

export function PaidToggle() {
  const r = useReader(), may = useMaySpeak();
  if (!may) return null;
  return (
    <Toggle name="Natural voice" icon="volume" on={!!r.settings.paidVoice} onChange={(paidVoice) => r.onSettings({ paidVoice })}
      about="Uses the paid voice, up to about 25 US cents per 10 minutes. The words are sent to OpenAI. The voice is made by AI, and may now and then say a word differently." />
  );
}
