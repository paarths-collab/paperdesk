// How a presentation is laid out to be read: a section for each slide, with its title, its words and the speaker's notes.
import { escText } from "./blocks";

export const SLIDES_MAX = 1000;
export const SLIDES_NOTE = "These were slides. Their words and pictures are here, but not their layout.";

export const slideHtml = (number: number, title: string, body: string, notes: string): string =>
  `<h2>${escText(title || `Slide ${number}`)}</h2>${body}${notes ? `<h3>Notes</h3>${notes}` : ""}`;
