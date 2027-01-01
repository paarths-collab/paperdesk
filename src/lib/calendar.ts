// A reminder that rings even when Paperdesk is closed: an action as an entry for the person's own calendar, either
// as an .ics file (RFC 5545) or as a link to Google Calendar's form, filled in. Pure functions; nothing is sent from
// here. Times are the clock on this device, said together with its time zone, so they stay put when clocks change.
import { daysLater, dayStart } from "./recall";
import { onDays, startDay, timeToday } from "./tasks";
import type { Task } from "./types";

/** How long the entry takes up: a calendar needs an end, and this is a nudge, not an appointment. */
const MINUTES = 15;
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

const pad = (n: number, width = 2) => String(n).padStart(width, "0");
/** "20260617T183000" on the clock of this device. */
const local = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
const utc = (at: number) => new Date(at).toISOString().replace(/[-:]|\.\d{3}/g, "");

export const zoneHere = (): string => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
};

/** When the entry first falls: the next time that is still to come, on a day the action is for. */
export function firstTime(t: Task, now: number): number {
  const time = t.remind || "09:00", from = t.repeat ? Math.max(dayStart(now), startDay(t)) : Math.max(dayStart(now), t.due ? startDay(t) : 0);
  // Two weeks always hold a day for every kind of repeat.
  for (let i = 0; i < 15; i++) {
    const day = daysLater(from, i), at = timeToday(time, day);
    if (at > now && (!t.repeat || onDays(t, day))) return at;
  }
  return timeToday(time, daysLater(from, 1));
}

/** The repeat rule ("" for a single action). Days are the calendar's: a time after midnight falls on the next one. */
export function repeatRule(t: Task, first: number): string {
  if (!t.repeat) return "";
  if (t.repeat === "daily") return "FREQ=DAILY";
  const date = new Date(first);
  if (t.repeat === "weekly") return `FREQ=WEEKLY;BYDAY=${WEEKDAYS[date.getDay()]}`;
  const late = date.getHours() < 4 ? 1 : 0; // Friday's reading day ends on Saturday at four
  return `FREQ=WEEKLY;BYDAY=${[1, 2, 3, 4, 5].map((d) => WEEKDAYS[d + late]).join(",")}`;
}

/** Commas, semicolons and backslashes have a meaning in a calendar file; line breaks are written as \n. */
export const escapeText = (s: string): string =>
  s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");

/** A line may be 75 bytes long at most. Longer ones go on after a space, never cut inside a letter. */
export function fold(line: string): string {
  const bytes = new TextEncoder();
  let out = "", now = "", size = 0;
  for (const letter of line) {
    const n = bytes.encode(letter).length;
    if (size + n > 75) { out += `${now}\r\n `; now = ""; size = 1; }
    now += letter;
    size += n;
  }
  return out + now;
}

// ── The time zone, written out ──
// A calendar has to be told what "Europe/Berlin" means. The browser knows; this asks it when the clocks change.

/** Minutes east of Greenwich at a moment. */
function offset(zone: string): (at: number) => number {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
  return (at) => {
    const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, Number(x.value)]));
    return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at / 1000) * 1000) / 60_000);
  };
}
interface Change { at: number; from: number; to: number }
function changesIn(at: (t: number) => number, year: number): Change[] {
  const out: Change[] = [], day = 86_400_000, end = Date.UTC(year + 1, 0, 1);
  let before = at(Date.UTC(year, 0, 1));
  for (let t = Date.UTC(year, 0, 1) + day; t <= end; t += day) {
    const after = at(t);
    if (after !== before) {
      let lo = t - day, hi = t;
      while (hi - lo > 60_000) { const mid = Math.floor((lo + hi) / 120_000) * 60_000; if (at(mid) === before) lo = mid; else hi = mid; }
      out.push({ at: hi, from: before, to: after });
    }
    before = after;
  }
  return out;
}
const zoneOffset = (m: number) => `${m < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(m) / 60))}${pad(Math.abs(m) % 60)}`;
/** The clock just before the change, as the standard wants it. */
const clockAt = (c: Change) => new Date(c.at + c.from * 60_000);
const stamp = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00`;

/** A yearly rule when the change comes by one (the last Sunday of March), else "" and each date is written. */
function yearly(list: Change[]): string {
  const all = list.map((c) => {
    const d = clockAt(c), days = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    return { month: d.getUTCMonth() + 1, day: WEEKDAYS[d.getUTCDay()], nth: Math.ceil(d.getUTCDate() / 7), last: d.getUTCDate() + 7 > days, clock: d.getUTCHours() * 60 + d.getUTCMinutes() };
  });
  const first = all[0], same = (k: "month" | "day" | "clock" | "nth") => all.every((x) => x[k] === first[k]);
  if (!same("month") || !same("day") || !same("clock")) return "";
  const nth = all.every((x) => x.last) ? -1 : same("nth") ? first.nth : 0;
  return nth ? `RRULE:FREQ=YEARLY;BYMONTH=${first.month};BYDAY=${nth}${first.day}` : "";
}

/** The VTIMEZONE lines of a zone, from the year before `year` and some years on. */
export function timeZoneLines(zone: string, year: number, years = 6): string[] {
  const at = offset(zone), out = ["BEGIN:VTIMEZONE", `TZID:${zone}`];
  const block = (kind: string, start: string, from: number, to: number, rule = "") =>
    out.push(`BEGIN:${kind}`, `DTSTART:${start}`, `TZOFFSETFROM:${zoneOffset(from)}`, `TZOFFSETTO:${zoneOffset(to)}`, ...(rule ? [rule] : []), `END:${kind}`);
  const byYear = Array.from({ length: years }, (_, i) => changesIn(at, year - 1 + i)), all = byYear.flat();
  if (!all.length) { const o = at(Date.UTC(year, 0, 1)); block("STANDARD", "19700101T000000", o, o); }
  else {
    const standard = Math.min(...all.flatMap((c) => [c.from, c.to])), kind = (c: Change) => (c.to === standard ? "STANDARD" : "DAYLIGHT");
    const rules = byYear.every((y) => y.length === 2) ? [0, 1].map((i) => yearly(byYear.map((y) => y[i]))) : [];
    if (rules.length && rules.every(Boolean)) byYear[0].forEach((c, i) => block(kind(c), stamp(clockAt(c)), c.from, c.to, rules[i]));
    else all.forEach((c) => block(kind(c), stamp(clockAt(c)), c.from, c.to));
  }
  out.push("END:VTIMEZONE");
  return out;
}

export interface Entry { now?: number; zone?: string; /** The item it came from. */ from?: string }

/** A later file of the same entry must carry a higher number, also when the form wasn't saved in between: the seconds
 *  since 2020 (above the numbers given out before, and within what a calendar can hold for decades). */
const sequence = (now: number) => Math.max(0, Math.floor((now - Date.UTC(2020, 0, 1)) / 1000));

/** One action's entry: its time, how it repeats, and an alarm. */
function event(t: Task, first: number, now: number, zone: string, about: string): string[] {
  const end = new Date(first + MINUTES * 60_000), rule = repeatRule(t, first), plain = zone === "UTC";
  const when = (name: string, d: Date) => (plain ? `${name}:${utc(d.getTime())}` : `${name};TZID=${zone}:${local(d)}`);
  return [
    "BEGIN:VEVENT", `UID:${t.id}@paperdesk`, `DTSTAMP:${utc(now)}`, `SEQUENCE:${sequence(now)}`,
    when("DTSTART", new Date(first)), when("DTEND", end), ...(rule ? [`RRULE:${rule}`] : []),
    `SUMMARY:${escapeText(t.text)}`, `DESCRIPTION:${escapeText(about)}`, "TRANSP:TRANSPARENT",
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(t.text)}`, "TRIGGER:PT0S", "END:VALARM",
    "END:VEVENT",
  ];
}

/** A calendar file with one entry for each of these, the item each came from named in its description. */
export function calendarOf(list: { task: Task; from?: string }[], { now = Date.now(), zone = zoneHere() }: Entry = {}): string {
  const entries = list.map(({ task, from }) => ({ task, from, first: firstTime(task, now) }));
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Paperdesk//Actions 1.0//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    ...(zone === "UTC" || !entries.length ? [] : timeZoneLines(zone, new Date(Math.min(...entries.map((e) => e.first))).getFullYear())),
    ...entries.flatMap(({ task, from, first }) => event(task, first, now, zone, [from && `From “${from}”`, "An action from your reading, in Paperdesk."].filter(Boolean).join("\n"))),
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** One action as a calendar file. */
export const ics = (t: Task, opts: Entry = {}): string => calendarOf([{ task: t, from: opts.from }], opts);

/** Outlook's "new event" form, filled in. It takes no repeat, so a habit is set there by hand. */
export function outlookLink(t: Task, { now = Date.now() }: Entry = {}): string {
  const first = firstTime(t, now), at = (n: number) => new Date(n).toISOString().replace(/\.\d{3}/, "");
  const p = new URLSearchParams({ path: "/calendar/action/compose", rru: "addevent", subject: t.text, startdt: at(first), enddt: at(first + MINUTES * 60_000), body: "An action from your reading, in Paperdesk." });
  return `https://outlook.live.com/calendar/deeplink/compose?${p}`;
}

/** Google Calendar's own "new event" form, filled in. The person presses Save there. The item's name isn't sent. */
export function googleLink(t: Task, { now = Date.now(), zone = zoneHere() }: Entry = {}): string {
  const first = firstTime(t, now), rule = repeatRule(t, first);
  const p = new URLSearchParams({
    action: "TEMPLATE", text: t.text, dates: `${local(new Date(first))}/${local(new Date(first + MINUTES * 60_000))}`, ctz: zone,
    details: "An action from your reading, in Paperdesk.", ...(rule ? { recur: `RRULE:${rule}` } : {}),
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}
