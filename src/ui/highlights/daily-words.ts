// The few words Home and the Highlights page share about the day's passages.
const NUMBERS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
export const thingsMarked = (n: number) => (n === 1 ? "One thing you marked" : `${NUMBERS[n] ?? n} things you marked`);
/** For the line that opens them: how many, or how many are left. */
export const dailyLine = (all: number, seen: number) => (seen ? `${all - seen} more from your reading` : `${all} from your reading`);
