import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { escapeText, firstTime, fold, googleLink, ics, repeatRule, timeZoneLines } from "./calendar";
import { normalizeTask } from "./studyRows";
import type { Task } from "./types";

beforeEach(() => vi.stubEnv("TZ", "Europe/Berlin"));
afterEach(() => vi.unstubAllEnvs());

const at = (day: number, h = 0, m = 0) => new Date(2026, 5, day, h, m).getTime();
/** Wednesday 17 June 2026, nine in the evening. */
const now = () => at(17, 21);
const task = (over: Partial<Task> = {}): Task => normalizeTask({ id: "a1", text: "Walk", remind: "08:00", created: at(1, 12), updatedAt: at(1, 12), ...over });
const lines = (s: string) => s.replace(/\r\n /g, "").split("\r\n");
/** The first line of the entry (not of the time zone) with this name, without it. */
const value = (s: string, name: string) => lines(s).slice(lines(s).indexOf("BEGIN:VEVENT")).concat(lines(s)).find((l) => l.startsWith(name))!.slice(name.length).replace(/^[:;]/, "");

describe("when the entry falls", () => {
  it("takes the next time still to come, on a day the action is for", () => {
    expect(firstTime(task(), now())).toBe(at(18, 8));
    expect(firstTime(task({ remind: "22:00" }), now())).toBe(at(17, 22));
    expect(firstTime(task({ due: at(24) }), now())).toBe(at(24, 8));
    expect(firstTime(task({ repeat: "weekly", due: at(16) }), now())).toBe(at(23, 8)); // Tuesdays
    expect(firstTime(task({ repeat: "weekdays" }), at(19, 21))).toBe(at(22, 8)); // Friday evening: Monday
    expect(firstTime(task({ repeat: "daily", due: at(30) }), now())).toBe(at(30, 8));
    expect(firstTime(task({ due: at(2) }), now())).toBe(at(18, 8)); // overdue
  });

  it("puts a time after midnight on the calendar's next day", () => {
    const t = task({ repeat: "weekdays", remind: "01:00" }), first = firstTime(t, now());
    expect(first).toBe(at(18, 1));
    expect(repeatRule(t, first)).toBe("FREQ=WEEKLY;BYDAY=TU,WE,TH,FR,SA");
  });

  it("writes the repeat rule", () => {
    expect(repeatRule(task(), now())).toBe("");
    expect(repeatRule(task({ repeat: "daily" }), now())).toBe("FREQ=DAILY");
    expect(repeatRule(task({ repeat: "weekdays" }), at(18, 8))).toBe("FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR");
    expect(repeatRule(task({ repeat: "weekly" }), at(22, 8))).toBe("FREQ=WEEKLY;BYDAY=MO");
  });
});

describe("the calendar file", () => {
  const long = "Walk, breathe; rest\\sleep — " + "बाहर टहलें और गहरी साँस लें। ".repeat(5) + "😀".repeat(30);

  it("has what RFC 5545 asks for", () => {
    const file = ics(task({ text: long, repeat: "daily" }), { now: now(), from: "Deep Work" });
    expect(file.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(file.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    const bytes = new TextEncoder();
    for (const l of file.split("\r\n")) expect(bytes.encode(l).length).toBeLessThanOrEqual(75);
    expect(lines(file).slice(0, 3)).toEqual(["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Paperdesk//Actions 1.0//EN"]);
    expect(value(file, "UID")).toBe("a1@paperdesk");
    expect(value(file, "DTSTAMP")).toBe("20260617T190000Z");
    expect(value(file, "DTSTART")).toBe("TZID=Europe/Berlin:20260618T080000");
    expect(value(file, "DTEND")).toBe("TZID=Europe/Berlin:20260618T081500");
    expect(value(file, "RRULE")).toBe("FREQ=DAILY");
    // Unfolding gives the words back, whole.
    expect(value(file, "SUMMARY")).toBe(escapeText(long));
    expect(value(file, "DESCRIPTION:From")).toContain("Deep Work");
    const alarm = lines(file).slice(lines(file).indexOf("BEGIN:VALARM"), lines(file).indexOf("END:VALARM"));
    expect(alarm).toContain("TRIGGER:PT0S");
    expect(alarm).toContain("ACTION:DISPLAY");
    for (const open of lines(file).filter((l) => l.startsWith("BEGIN:"))) expect(lines(file)).toContain(open.replace("BEGIN", "END"));
  });

  it("escapes what has a meaning, and nothing else", () => {
    expect(escapeText("a;b,c\\d\ne: f")).toBe("a\\;b\\,c\\\\d\\ne: f");
    expect(fold("x".repeat(160)).split("\r\n").map((l) => l.length)).toEqual([75, 75, 12]);
  });

  it("says what the time zone means", () => {
    const zone = timeZoneLines("Europe/Berlin", 2026).join("\n");
    expect(zone).toContain("TZID:Europe/Berlin");
    expect(zone).toContain("RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU");
    expect(zone).toContain("RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU");
    expect(zone).toContain("TZOFFSETFROM:+0100\nTZOFFSETTO:+0200");
    const india = timeZoneLines("Asia/Kolkata", 2026);
    expect(india).toContain("TZOFFSETTO:+0530");
    expect(india.filter((l) => l === "BEGIN:DAYLIGHT")).toHaveLength(0);
    const west = timeZoneLines("America/New_York", 2026).join("\n");
    expect(west).toContain("BYMONTH=3;BYDAY=2SU");
    expect(west).toContain("TZOFFSETTO:-0400");
  });

  it("needs no zone for Greenwich", () => {
    vi.stubEnv("TZ", "UTC");
    const file = ics(task(), { now: Date.UTC(2026, 5, 17, 21), zone: "UTC" });
    expect(value(file, "DTSTART")).toBe("20260618T080000Z");
    expect(file).not.toContain("VTIMEZONE");
  });
});

describe("the Google Calendar link", () => {
  it("fills in the form and leaves the item's name out", () => {
    const url = new URL(googleLink(task({ repeat: "weekly", due: at(22), text: "Call mum & dad" }), { now: now(), from: "A private book" }));
    expect(url.origin + url.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      action: "TEMPLATE", text: "Call mum & dad", dates: "20260622T080000/20260622T081500", ctz: "Europe/Berlin",
      details: "An action from your reading, in Paperdesk.", recur: "RRULE:FREQ=WEEKLY;BYDAY=MO",
    });
  });

  it("numbers a later file of the same entry higher, though the action wasn't saved in between", () => {
    const t = task({ remind: "18:00" }), now = Date.UTC(2026, 11, 26, 10);
    const sequence = (file: string) => Number(/SEQUENCE:(\d+)/.exec(file)![1]);
    const first = sequence(ics(t, { now })), second = sequence(ics({ ...t, remind: "20:00" }, { now: now + 5000 }));
    expect(second).toBeGreaterThan(first);
    expect(first).toBeGreaterThan(30_000_000); // above what files made before this carry
    expect(second).toBeLessThan(2 ** 31);
  });
});
