// An item of a reading list whose text isn't here yet. On its own, so that the library and Home can ask cheaply.
export const LATER = "later";
export const isLater = (d: { extractor?: string }): boolean => d.extractor === LATER;
