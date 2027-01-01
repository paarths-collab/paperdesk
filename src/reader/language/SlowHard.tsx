// The one switch for "a slower pace where the text is hard", shown beside every speed.
import { useReader } from "../reader";
import { Toggle } from "../sheet";

export function SlowHard() {
  const r = useReader(), { modes } = r.settings;
  return <Toggle name="Take more time over hard passages" about="What moves or reads by itself slows a little, then comes back." on={!!modes.slowHard} onChange={(on) => r.onSettings({ modes: { ...modes, slowHard: on || undefined } })} />;
}
