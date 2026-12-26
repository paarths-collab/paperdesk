// "By Ann Writer": the line above a text that says who wrote it.

/** The small words within a name: "Vincent van Gogh", "Ada Brook and Sam Lee". */
const IN_NAMES = /^(and|&|und|et|y|e|og|och|of|de|da|di|du|des|del|della|van|von|der|den|ter|la|le|el|al|bin|ibn|ben)$/i;
/** "By Ann Writer", on a line of its own, says who wrote it. "By now it was dark." doesn't. */
export function nameAfterBy(line: string): string {
  const name = /^\W*(?:by|written by|von|par|por|di|door|av)\s+(.{3,70}?)\W*$/iu.exec(line.trim())?.[1] ?? "";
  return /^\p{L}/u.test(name) && name.split(/\s+/).every((word, i) => /^[("'“‘]?\p{Lu}/u.test(word) || (i > 0 && IN_NAMES.test(word))) ? name : "";
}
