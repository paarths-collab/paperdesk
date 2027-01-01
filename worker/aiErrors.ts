/** Codes the AI routes answer with (the app's AiError codes that can come from the server). */
export type AiServerCode = "off" | "not-set-up" | "limit" | "unauthorized" | "network" | "too-long" | "server" | "bad-request";

const STATUS: Record<AiServerCode, number> = {
  off: 409,
  "not-set-up": 503,
  limit: 429,
  unauthorized: 401,
  network: 502,
  "too-long": 413,
  server: 502,
  "bad-request": 400,
};

/** A problem to show the person, in plain English. Never carries OpenAI's own message (it can echo key fragments). */
export class AiHttpError extends Error {
  code: AiServerCode;
  status: number;
  constructor(code: AiServerCode, message: string, status = STATUS[code]) {
    super(message);
    this.name = "AiHttpError";
    this.code = code;
    this.status = status;
  }
}

// Shown to whoever is reading: how to add the key is said in Settings → AI, to whoever set Paperdesk up.
export const NOT_SET_UP = "AI isn't set up here yet. Everything else works.";

/** Plain-English meaning of an OpenAI error reply. `type`/`code` come from its JSON body; its message is never used. */
export function openAiError(status: number, type = "", code = ""): AiHttpError {
  const t = `${type} ${code}`.toLowerCase();
  if (status === 401) {
    return new AiHttpError("not-set-up", "OpenAI refused Paperdesk's key, so AI can't answer. Whoever set Paperdesk up needs to give it a new key. Everything else works.");
  }
  if (status === 403) {
    return new AiHttpError("server", "This AI model isn't allowed for Paperdesk yet. Whoever set Paperdesk up can allow it with OpenAI.");
  }
  if (status === 404) {
    return new AiHttpError("server", "OpenAI doesn't offer this AI model to Paperdesk. Try another one, or ask whoever set Paperdesk up.");
  }
  if (status === 429) {
    if (/insufficient_quota|billing|quota/.test(t)) {
      return new AiHttpError("server", "Paperdesk's OpenAI credits or monthly spending limit have run out. Whoever set Paperdesk up can top them up. Everything else works.");
    }
    return new AiHttpError("server", "OpenAI says to slow down (too many requests). Wait a minute and try again.");
  }
  if (status === 400 || status === 413 || status === 422) {
    if (/context_length|too_long|too large|string_above_max_length/.test(t)) {
      return new AiHttpError("too-long", "That's too much text for the AI in one go. Try a shorter selection.");
    }
    return new AiHttpError("server", "OpenAI couldn't handle that request. Try again, or try a shorter question.");
  }
  if (status >= 500) {
    return new AiHttpError("server", "OpenAI is busy or having problems right now. Try again in a few minutes.");
  }
  return new AiHttpError("server", `OpenAI answered with error ${status}. Try again later.`);
}
