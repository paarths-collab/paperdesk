/** The only reader data that can accompany one request to the reading coach. */
export interface HermesInput {
  passage: string;
  goal: string;
  memory: string;
  question: string;
  preferred: "card" | "action" | "auto";
}

export interface HermesSuggestion {
  kind: "card" | "action" | "none";
  title: string;
  answer: string;
  why: string;
  quote: string;
}

const fits = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length <= max && !value.includes("\0");

/** Validate at both ends. A paraphrase must never become an anchor in the book. */
export function readSuggestion(raw: unknown, passage: string): HermesSuggestion | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { kind, title, answer, why, quote } = raw as Record<string, unknown>;
  if (kind !== "card" && kind !== "action" && kind !== "none") return null;
  if (kind === "none" && Object.keys(raw).length === 1) return { kind, title: "", answer: "", why: "", quote: "" };
  if (Object.keys(raw).length !== 5 || !fits(title, 300) || !fits(answer, 800) || !fits(why, 400) || !fits(quote, 400)) return null;
  if (kind === "none") {
    if (title.trim() || answer.trim() || quote.trim()) return null;
  } else {
    if (!title.trim() || !why.trim() || !quote.trim() || !passage.includes(quote)) return null;
    if (kind === "card" && !answer.trim()) return null;
  }
  return { kind, title: title.trim(), answer: answer.trim(), why: why.trim(), quote };
}
