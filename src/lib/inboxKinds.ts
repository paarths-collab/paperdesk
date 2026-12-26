// Which part of the app understands each kind of letter in the server's letter box, and what is said when some arrive.
import { onArrived, startInbox, understands, type Letter } from "./inbox";

/** "3 things arrived from Shortcuts", or letters. */
export function arrivedText(letters: Letter[]): { text: string; href: string; label: string } {
  const sent = letters.filter((l) => l.kind === "in"), mail = letters.length - sent.length;
  if (!sent.length) return { text: mail === 1 ? "A letter arrived" : `${mail} letters arrived`, href: "#/letters", label: "See" };
  // Asked to be heard: the message leads straight to the player.
  if (letters.length === 1 && sent[0].meta.listen) return { text: `Ready to hear, from ${String(sent[0].meta.from || "another app")}`, href: `#/read/in-${sent[0].id}?do=listen`, label: "Listen" };
  const from = [...new Set(sent.map((l) => String(l.meta.from || "another app")))];
  const things = sent.length === 1 ? "1 thing" : `${sent.length} things`;
  return { text: `${things} arrived from ${from.length === 1 ? from[0] : "your apps"}${mail ? `, and ${mail === 1 ? "a letter" : `${mail} letters`}` : ""}`, href: "#/inbox", label: "See" };
}

export function startLetterBox(say: (text: string, action: { label: string; run: () => void }) => void): void {
  understands("mail", async () => (await import("./mail/senders")).takeLetter);
  understands("in", async () => (await import("./connect")).takeSent);
  onArrived((letters) => {
    const { text, href, label } = arrivedText(letters);
    // The screen that shows them says it better: they are there to see.
    if (location.hash.split("?")[0] === href) return;
    say(text, { label, run: () => { location.hash = href.slice(1); } });
  });
  startInbox();
  void import("./connect").then((m) => m.startConnect(), () => { /* offline without it */ });
}
