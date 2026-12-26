// What is making the sound just now: the reading voice, a conversation, or a translation read aloud. Only one is heard
// at a time, and "pause", "play" and "stop in ten minutes" mean the one that was heard last.
import type { KitApi } from "./kit";
import type { Reader } from "./reader";

export interface Sound {
  playing(): boolean;
  pause(): void;
  /** Goes on where it was paused. */
  resume(): void;
  /** Null: it doesn't stop by itself any more. */
  stopAfter(minutes: number | null): void;
  /** A line back or on, where it goes by lines. */
  skip?(by: 1 | -1): void;
}

/** Those besides the reading voice, and which of them was heard last (null: the reading voice). */
interface Room { others: Set<Sound>; last: Sound | null }
const rooms = new WeakMap<KitApi, Room>();
const hush = (room: Room, but?: Sound) => room.others.forEach((s) => { if (s !== but && s.playing()) s.pause(); });

function roomOf(api: KitApi): Room {
  let room = rooms.get(api);
  if (room) return room;
  const made: Room = (room = { others: new Set(), last: null });
  rooms.set(api, made);
  // (For as long as the engine lives.) The reading voice started: the others are quiet.
  api.on("narration", (s) => { if (s.playing) { made.last = null; hush(made); } });
  return made;
}

/** A conversation or the like is there to be played. Returns how to take it away again. */
export function join(api: KitApi, sound: Sound): () => void {
  const room = roomOf(api);
  room.others.add(sound);
  if (!api.narrator.state().playing) room.last = sound;
  return () => { room.others.delete(sound); if (room.last === sound) room.last = null; };
}

/** It is about to make a sound: everything else stops. */
export function take(api: KitApi, sound: Sound): void {
  const room = roomOf(api);
  api.narrator.pause();
  hush(room, sound);
  room.last = sound;
}

/** The one that is being heard, else the one that was heard last. */
export function soundingOf(r: Reader): Sound {
  const api = r.api!, room = rooms.get(api), narrator = api.narrator;
  const other = !narrator.state().playing && room && ([...room.others].find((s) => s.playing()) ?? room.last);
  return other || {
    playing: () => narrator.state().playing,
    pause: () => narrator.pause(),
    resume: () => { if (!narrator.state().playing) r.run("listen"); },
    stopAfter: (minutes) => narrator.stopAfter(minutes === null ? null : { minutes }),
  };
}
