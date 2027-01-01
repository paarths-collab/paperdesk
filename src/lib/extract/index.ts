// Part B: extraction. Everything the app needs from here is exported below (see CONTRACTS.md, section B).
export { fetchPage } from "./fetch";
/** Finding the article in a page takes a quarter of the app's code and is only needed when one is saved, so it comes then. */
export const extractArticle: typeof import("./article").extractArticle = async (...page) => (await import("./article")).extractArticle(...page);
export { extractPasted, textToResult } from "./paste";
export { pdfToResult, pdfSourceKey } from "./pdf";
export { sanitizeArticle } from "./sanitize";
export { normalizeUrl, sourceKeyForUrl } from "./url";
export { classify, GENRES } from "./classify";
