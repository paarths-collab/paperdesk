// What the Notes screens use from the other parts: everything in deps.ts, plus the step-2 notes functions
// from repo.ts. Tests replace this with one vi.mock("./notesDeps").
export * from "./deps";
export { setNoteTags, keepNoteVersion, listHighlights, getHighlight, getArticleNote, putHighlight, removeHighlight, putHighlights, putBackHighlights, removeHighlights, inOneGo, allWords } from "../lib/repo";
export { saveCards } from "../lib/study";
