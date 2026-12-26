// Dates as readers write them: in the person's language, with month names, in either order.
import { fold } from "../search";

const LOCALES = ["en", "de", "fr", "es", "it", "pt", "nl", "sv", "da", "nb", "fi", "pl", "cs", "tr", "id", "ru"];

let months: Map<string, number> | null = null;
function monthNames(): Map<string, number> {
  if (months) return months;
  months = new Map();
  for (const locale of LOCALES) {
    for (const style of ["long", "short"] as const) {
      // In a whole date and alone: many languages decline the month ("3 stycznia").
      const fmt = new Intl.DateTimeFormat(locale, { month: style, day: "numeric", timeZone: "UTC" });
      const alone = new Intl.DateTimeFormat(locale, { month: style, timeZone: "UTC" });
      for (let m = 0; m < 12; m++) {
        const d = new Date(Date.UTC(2021, m, 3));
        const inDate = fmt.formatToParts(d).find((p) => p.type === "month")?.value ?? "";
        for (const name of [inDate, alone.format(d)]) {
          const key = fold(name).replace(/\./g, "");
          if (key.length >= 3 && !/\d/.test(key) && !months.has(key)) months.set(key, m);
        }
      }
    }
  }
  return months;
}

const valid = (y: number, m: number, d: number, h = 0, min = 0, s = 0): number => {
  if (y < 1990 || y > 2200 || m < 0 || m > 11 || d < 1 || d > 31) return 0;
  return new Date(y, m, d, h, min, s).getTime();
};

/** Machine dates: "2024-03-05 14:12:00", with or without "T", zone and fractions. Without a zone, `utc` says how to take it. */
export function isoDate(said: string | undefined, utc = false): number {
  const m = /^\s*(\d{4}-\d\d-\d\d)(?:[ T](\d\d:\d\d(?::\d\d)?)(\.\d+)?)?\s*(Z|[+-]\d\d(?::?\d\d)?)?/.exec(said ?? "");
  if (!m) return 0;
  const [, day, time = "00:00:00", part = "", zone = utc ? "Z" : ""] = m;
  const t = new Date(`${day}T${time}${part.slice(0, 4)}${/^[+-]\d\d$/.test(zone) ? `${zone}:00` : zone}`).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** A date in words or figures, in any common language; 0 when day and month can't be told apart safely. */
export function looseDate(said: string): number {
  const s = fold(said.replace(/\u00a0|\u202f/g, " "));
  let h = 0, min = 0, sec = 0;
  // An offset right after the time goes with it ("14:12 +01:00").
  const clock = /(\d{1,2}):(\d\d)(?::(\d\d))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?(?:\s*[+-]\d\d:?\d\d\b)?/.exec(s);
  if (clock) {
    h = Number(clock[1]); min = Number(clock[2]); sec = Number(clock[3] ?? 0);
    if (clock[4]?.startsWith("p") && h < 12) h += 12;
    if (clock[4]?.startsWith("a") && h === 12) h = 0;
    if (/下午|午後/.test(s) && h < 12) h += 12;
  }
  const east = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/.exec(s);
  if (east) return valid(Number(east[1]), Number(east[2]) - 1, Number(east[3]), h, min, sec);
  const rest = (clock ? s.replace(clock[0], " ") : s).replace(/(?:gmt|utc)\s*[+-]\d{1,2}(?::?\d\d)?\b/, " ");
  // Figures as a spreadsheet writes them, taken only where day and month can't be mistaken.
  const figures = /^\s*(\d{1,2})([/.])(\d{1,2})\2(\d{4})(?!\d)/.exec(rest);
  if (figures) {
    const first = Number(figures[1]), second = Number(figures[3]);
    if (first !== second && first <= 12 && second <= 12) return 0;
    const [day, month] = second <= 12 ? [first, second] : [second, first];
    return valid(Number(figures[4]), month - 1, day, h, min, sec);
  }
  // Old Kindles write the year with two figures: "6 July 12".
  const short = /(?<![\d:])\d{1,2}(?![\d:])[^\d]+?(?<![\d:])(\d\d)(?![\d:])/.exec(rest)?.[1];
  const year = /\b(19\d\d|20\d\d)\b/.exec(rest)?.[1] ?? (short && `20${short}`);
  if (!year) return 0;
  for (const word of rest.match(/\p{L}{3,}/gu) ?? []) {
    const month = monthNames().get(word);
    if (month === undefined) continue;
    const day = /(?<!\d)(\d{1,2})(?!\d)/.exec(rest)?.[1];
    return day ? valid(Number(year), month, Number(day), h, min, sec) : 0;
  }
  return isoDate(rest);
}
