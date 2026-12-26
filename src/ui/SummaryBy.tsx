import type { Doc } from "../lib/types";
import "./summary-by.css";

/** The word under a summary that the AI wrote. It goes by itself once the person has changed the summary. */
export function SummaryBy({ doc }: { doc: Pick<Doc, "summary" | "aiSummary"> }) {
  return doc.summary && doc.summary === doc.aiSummary ? <small className="summary-by" lang="en" dir="ltr">Summary written by AI</small> : null;
}
