// The microphone in the voice bar: there only where this device can hear.
import { useReader } from "../reader";
import { Icon } from "../shared";

export function TalkButton() {
  const { can, run } = useReader();
  return can("talk") ? <button type="button" aria-label="Tell it what to do" title="Tell it what to do (.)" onClick={() => run("talk")}><Icon name="mic" /></button> : null;
}
