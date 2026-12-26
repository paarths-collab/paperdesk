// Reading presets: several ways to read, switched on together with one tap. Six come with the app, one for each
// answer to "How are you feeling today?"; people save their own next to them. Using one only changes this visit
// (see Visit), so a tired evening doesn't change how the page looks tomorrow, unless the person keeps it.
import { listPresets } from "./study";
import { DEFAULT_MODES } from "./reading";
import type { Preset, ReadingModes, Settings } from "./types";

export type MoodId = "tired" | "distracted" | "focused" | "busy" | "studying" | "revising";
export interface Mood {
  id: MoodId;
  emoji: string;
  /** "Tired" */
  name: string;
  /** What happens, in a few words. */
  note: string;
  preset: Preset;
  /** The aids it switches on. It adds them to the person’s own and takes none away. */
  sets: Partial<ReadingModes>;
}

const builtIn = (id: string, name: string, note: string, p: Partial<Omit<Preset, "modes">> & { modes?: Partial<Preset["modes"]> }): Preset => ({
  id, name, note, start: "page", comfort: null, minutes: 0, questions: false, panel: "", created: 0, updatedAt: 0, deleted: false, ...p,
  modes: { ...DEFAULT_MODES, ...p.modes },
});

export const MOODS: readonly Mood[] = [
  { id: "tired", emoji: "🥱", name: "Tired", note: "Listen, with the words marked as they’re read", preset: { start: "listen", modes: { guide: "sentence" } } },
  { id: "distracted", emoji: "😵", name: "Distracted", note: "One sentence at a time", preset: { start: "sentence", modes: { guide: "sentence", spotlight: true } } },
  { id: "focused", emoji: "🧠", name: "Focused", note: "A quiet page, with your notes close by", preset: { panel: "notepad" } },
  { id: "busy", emoji: "⏳", name: "Busy", note: "Five minutes, then a good place to stop", preset: { minutes: 5, modes: { guide: "sentence" } } },
  { id: "studying", emoji: "📚", name: "Studying", note: "Questions as you read, with help one tap away", preset: { questions: true, panel: "ask" } },
  { id: "revising", emoji: "🔄", name: "Revising", note: "Your highlights, and questions about them", preset: { start: "recall", questions: true, panel: "highlights" } },
].map((m) => ({ ...m, id: m.id as MoodId, sets: (m.preset as Partial<Preset>).modes ?? {}, preset: builtIn(m.id, m.name, m.note, m.preset as Partial<Preset>) }));
export const moodOf = (id: string): Mood | undefined => MOODS.find((m) => m.id === id);

/** Every preset that can be picked: the person's own, then the built-in ones. */
export const allPresets = async (): Promise<Preset[]> => [...(await listPresets()), ...MOODS.map((m) => m.preset)];
export const findPreset = async (id: string): Promise<Preset | undefined> => (id ? moodOf(id)?.preset ?? (await listPresets()).find((p) => p.id === id) : undefined);

/** Settings that hold for this visit only, on top of the saved ones. */
export interface Visit {
  /** The preset in use. */
  preset: Preset;
  patch: Partial<Pick<Settings, "modes" | "comfort" | "preset">>;
  /** How the person read before it, so that the next mood starts from that and not from this one. */
  own?: ReadingModes;
  /** What it began besides the settings, and ends again when they go back. */
  started?: Started;
}
export interface Started {
  /** The tab of the side panel it opened. */
  panel?: Preset["panel"];
  voice?: boolean;
  focus?: boolean;
}
/** `own`: how the person reads. A mood adds its aids to those; a preset they saved themselves replaces them all. */
export const visitFor = (preset: Preset, own?: ReadingModes): Visit => ({
  preset,
  own,
  patch: {
    modes: own && moodOf(preset.id) ? { ...own, ...moodOf(preset.id)!.sets } : { ...preset.modes },
    preset: preset.id, ...(preset.comfort ? { comfort: { ...preset.comfort } } : {}),
  },
});
/** A new preset from how the reader is set now. */
export const presetFrom = (s: Pick<Settings, "modes" | "comfort">, name: string, more: Partial<Preset> = {}): Pick<Preset, "name"> & Partial<Preset> =>
  ({ name: name.trim().slice(0, 40) || "My preset", modes: { ...s.modes }, comfort: { ...s.comfort }, ...more });
