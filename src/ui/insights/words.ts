// How the numbers are put on the Insights screens.
import { dateOf } from "./logic";

export const many = (n: number, thing: string): string => `${n.toLocaleString("en-GB")} ${thing}${n === 1 ? "" : "s"}`;
export const minutesText = (n: number) => many(n, "minute");
// Made once: the year's calendar names hundreds of days, and making a formatter each time is slow on a phone.
const format = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", o);
const LONG = format({ weekday: "long", day: "numeric", month: "long" }), WITH_YEAR = format({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const WEEKDAY = format({ weekday: "short" }), SHORT = format({ day: "numeric", month: "short" });
export const longDay = (key: string, year = false) => (year ? WITH_YEAR : LONG).format(dateOf(key)).replace(",", "");
export const shortDay = (key: string) => WEEKDAY.format(dateOf(key));
export const dateShort = (key: string) => SHORT.format(dateOf(key));
/** "3 actions done, 24 highlights and 5 notes" */
export const listed = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`);
