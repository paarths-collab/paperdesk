// The paid voice for ordinary reading aloud: the narrator asks it for a sentence at a time (narrator.ts).
import { useEffect } from "react";
import { makeSoundPlayer, paidSound, type SoundPlayer } from "../../lib/audio";
import { useSpeech } from "../../lib/service";
import { useAiHold } from "../../lib/aiHold";
import { useAiHelp } from "../aiHelp";
import { silence } from "../listen/device";
import type { PaidVoice } from "../kit";
import { useReader } from "../reader";
import { useActive } from "../audiobook/active";

/** May this item's words be sent to the paid voice at all? "yes": it is there, AI is on, and the item isn't kept from
 *  it. "selection": only words the person selects may leave the device, and a voice reads the text on by itself. */
export function usePaidLeave(): "yes" | "selection" | "no" {
  const { doc, settings } = useReader(), there = useSpeech(), hold = useAiHold(doc), { share } = useAiHelp();
  if (!there || !settings.ai.enabled || hold) return "no";
  return share === "passage" ? "selection" : "yes";
}
export const useMaySpeak = (): boolean => usePaidLeave() === "yes";

export function makeNatural(docId: string, player: SoundPlayer = makeSoundPlayer()): PaidVoice {
  let run = 0;
  return {
    prime: () => player.prime(silence()),
    say(text, rate, ahead, on) {
      const mine = ++run;
      paidSound(docId, text, "reader").then((sound) => {
        if (mine !== run) return;
        player.play(sound, rate, { ended: () => mine === run && on.ended(), interrupted: () => mine === run && on.interrupted(), failed: () => mine === run && on.failed("This sound couldn’t be played. Your device’s voice reads on.") });
        for (const next of ahead) paidSound(docId, next, "reader").catch(() => {});
      }, (e: unknown) => { if (mine === run) on.failed(e instanceof Error ? e.message : "The paid voice didn’t answer."); });
    },
    stop() { run++; player.pause(); },
    rate: (rate) => player.setRate(rate),
  };
}

export function useNaturalVoice(): void {
  const { api, doc, settings } = useReader(), may = useMaySpeak(), recorded = !!useActive();
  // A recording that is switched on is the voice.
  const on = may && !!settings.paidVoice && !recorded;
  useEffect(() => {
    if (!api || !on) return;
    api.narrator.setPaid(makeNatural(doc.id));
    return () => api.narrator.setPaid(null);
  }, [api, doc.id, on]);
}
