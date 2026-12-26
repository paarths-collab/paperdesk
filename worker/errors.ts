import type { ReaderErrorCode } from "../src/lib/types";

/** Codes the server can answer with. "unauthorized" is server-only (it isn't in ReaderErrorCode yet). */
export type ServerErrorCode = ReaderErrorCode | "unauthorized" | "not-picture";

const STATUS: Partial<Record<ServerErrorCode, number>> = {
  "bad-url": 400,
  "not-public": 400,
  unauthorized: 401,
  robots: 403,
  "too-big": 413,
  "not-html": 422,
  "not-picture": 422,
  "no-article": 422,
  blocked: 502,
  network: 502,
  timeout: 504,
};

export function statusFor(code: ServerErrorCode): number {
  return STATUS[code] ?? 502;
}

/** A problem to show the person, in plain English, with a code the app can act on. */
export class FetchError extends Error {
  code: ServerErrorCode;
  status: number;
  constructor(code: ServerErrorCode, message: string, status = statusFor(code)) {
    super(message);
    this.name = "FetchError";
    this.code = code;
    this.status = status;
  }
}

export const MESSAGES = {
  badLink: "That link isn't valid. Check it and try again.",
  needScheme: "Use a full link starting with https://",
  notPublic: "That address isn't a public website.",
  badPort: "Only links on the standard web ports (80 and 443) can be fetched.",
  redirectNotPublic: "That link redirects to an address that isn't a public website.",
  redirectBad: "That link redirects to something that isn't a web page.",
  tooManyRedirects: "That link redirects too many times.",
  blocked: "That site blocked automatic downloads. Use Capture from my browser or Paste.",
  robots: "That site asks apps not to download its pages automatically (robots.txt). Use Capture from my browser or Paste.",
  tooBig: "That page is too large to import (over 6 MB).",
  timeout: "That site took too long to answer.",
  network: "Couldn't reach that site. Check the link and your internet connection.",
  tls: "That site's secure connection couldn't be verified, so it wasn't fetched.",
} as const;
