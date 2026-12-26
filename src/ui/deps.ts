// Everything the shell uses from the other parts, in one place (names exactly as CONTRACTS.md gives them).
// Screens import from here, so tests can replace all of it with one vi.mock("./deps").
export {
  listDocs,
  docTitles,
  docLocks,
  docFolders,
  getDoc,
  findBySource,
  findRemoved,
  saveDoc,
  updateDoc,
  removeDoc,
  allHighlights,
  getSettings,
  setSettings,
  takeLook,
  DEFAULT_SETTINGS,
  // Not in CONTRACTS.md: part C added these to offer copying a local-mode library into an account.
  // Folders ("projects").
  listFolders,
  createFolder,
  renameFolder,
  moveFolder,
  removeFolder,
  moveDocs,
  // Standalone notes.
  listNotes,
  getNote,
  newNote,
  saveNote,
  pinNote,
  removeNote,
  restoreNote,
} from "../lib/repo";
export { longMatches, searchTexts } from "../lib/librarySearch";
export { restoreFromTrash } from "../lib/trash";
// Files of every kind, and doubles.
export { ACCEPT, fileKey, importFile, wasStopped } from "../lib/import";
export { findDoubles, findGroups, pairKey, saidProgress, saidTraces, tracesOf } from "../lib/duplicates";
// Study: flashcards, actions, sessions, presets and what was worked out about an item.
export {
  listCards, allCards, cardsFor, dueCards, addCards, addCard, updateCard, removeCard, gradeCard, undoGrade,
  listTasks, allTasks, addTask, updateTask, removeTask, listSessions, saveSession, removeSession,
  listBookmarks, listPresets, savePreset, removePreset, getKept, listKept, keep, removeKept, putFile, getFile, removeFile, filesSize, soundSize, removeAllSounds,
} from "../lib/study";
export { listHearts, setHeart } from "../lib/hearts";
export { useLive } from "../lib/useLive";
export { docPlaces } from "../lib/repo";
export { exportFiles, exportNotesMarkdown, importAll } from "../lib/exporter";
export {
  fetchPage,
  extractArticle,
  extractPasted,
  pdfToResult,
  sanitizeArticle,
  sourceKeyForUrl,
  classify,
  GENRES,
} from "../lib/extract/index";
export { readerScreen, applyAppearance, mirrorAppearance } from "../reader";
// Step 2: AI (src/lib/ai.ts).
export { askAi, askData, AiError, useAiUsage, useAiSettings, classifyDoc, findFreeCopy, copyForChatGpt } from "../lib/ai";
