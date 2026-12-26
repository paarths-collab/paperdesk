// A voice that is reading waits while someone thinks, and goes on afterwards: after the small question, after the whole
// check, and also when the one leads to the other.
import { useMemo, useRef } from "react";
import { useReader } from "../reader";

export interface Voice {
  /** Lets it wait, when it is reading. */
  hold(): void;
  /** Lets it go on, unless someone started or stopped it in the meantime. */
  goOn(): void;
  /** It stays as it is. */
  leave(): void;
}
export function useVoice(): Voice {
  const { api } = useReader(), waits = useRef(false);
  return useMemo(() => ({
    hold() { if (api?.narrator.state().playing) { api.narrator.pause(); waits.current = true; } },
    goOn() {
      const now = api?.narrator.state();
      if (waits.current && now?.active && !now.playing) api!.narrator.play();
      waits.current = false;
    },
    leave() { waits.current = false; },
  }), [api]);
}
