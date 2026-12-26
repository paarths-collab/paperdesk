// What is offered while listening: a word about a voice that isn't there, and what to do at the end.
import { useEffect, useRef } from "react";
import { useKitEvent, useReader } from "../reader";
import { whySilent } from "./say";

/** Said once until the app is opened again: a device doesn't grow a voice between two articles. */
const explained = new Set<string>();

export function useOffers(): void {
  const r = useReader(), { api, offers, withdraw } = r, before = useRef({ playing: false, active: false }), ended = useRef(false);
  const latest = useRef(r);
  latest.current = r;
  useKitEvent("narration", (s) => {
    const was = before.current;
    before.current = s;
    if (s.playing) { withdraw("heard"); if (s.silent) explain(s.silent); }
    if (was.active && !s.active && s.ended === "text") theEnd();
    if (!s.active) withdraw("no-voice");
  });

  function theEnd() {
    // One sentence at a time has a last card of its own.
    if (latest.current.window === "sentence") return;
    // Once is enough: someone who listens to it again knows what can be done.
    if (ended.current) { r.toast("That’s the end"); return; }
    ended.current = true;
    const finish = { label: "Mark as finished", run: () => { if (!latest.current.doc.done) latest.current.run("done"); } };
    r.offer({ id: "heard", icon: "headphones", text: <span className="ln-end">That’s the end.</span>, actions: [{ label: "Check what you remember", run: () => latest.current.run("check") }, ...(r.doc.done ? [] : [finish])] });
  }

  function explain(silent: "voice" | "language" | "online") {
    const lang = api!.narrator.lang(), key = `${silent} ${lang}`, why = whySilent({ silent }, lang);
    if (explained.has(key) || !why) return;
    explained.add(key);
    const online = api!.narrator.voices().find((v) => !v.local);
    const use = () => {
      if (!online) return;
      latest.current.api?.narrator.setVoice(online.name, true);
      latest.current.onSettings({ voice: { ...latest.current.settings.voice, name: online.name } });
    };
    r.offer({ id: "no-voice", icon: "volume", ...why, ...(silent === "online" ? { actions: [{ label: "Use it", run: use }, { label: "Follow silently", run: () => {} }] } : { actions: [], seconds: 14 }) });
  }

  // Another part has something to say about the end as well (a session that is over): one of them is enough.
  const other = offers.some((o) => o.id !== "heard" && (o.priority ?? 0) > 0);
  useEffect(() => { if (other) withdraw("heard"); }, [other, withdraw]);
}
