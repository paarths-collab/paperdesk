import type { StudyTable, SyncTable } from "./db";
import { STUDY_TABLES } from "./db";
import { DEFAULT_SETTINGS, mergeSettings, normalizeDoc, normalizeFolder, normalizeHighlight, normalizeNote, normalizePosition } from "./repo";
import { normalizeStudy } from "./studyRows";

export const isStudy = (table: string): table is StudyTable => STUDY_TABLES.includes(table as StudyTable);
/** A row from another device, a file or an earlier version, with every field in order. */
export const normalizeRow = (table: SyncTable, row: any): any =>
  table === "docs" ? normalizeDoc(row)
  : table === "notes" ? normalizeNote(row)
  : table === "folders" ? normalizeFolder(row)
  : table === "highlights" ? normalizeHighlight(row)
  : table === "positions" ? normalizePosition(row)
  : isStudy(table) ? normalizeStudy(table, row)
  : { ...mergeSettings(DEFAULT_SETTINGS, row), key: "me" };
