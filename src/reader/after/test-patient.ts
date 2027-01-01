// For tests: what follows a press often waits for the stores, and those are slow on a busy machine. Here each step
// lets them finish first, instead of hoping that a fixed moment is long enough.
import { db } from "../../lib/db";
import type { Shown } from "../test-reader";

/** Reading from all tables has to wait for what is still being saved. A few rounds, because one step leads to the next. */
async function stores(): Promise<void> {
  for (let i = 0; i < 8; i++) await db().transaction("r", db().tables, () => db().cards.count());
}

export function patient(s: Shown): Shown {
  const p = Object.create(s) as Shown;
  p.act = (fn) => s.act(async () => { await fn(); await stores(); });
  p.run = async (id, arg) => { let done = false; await p.act(() => { done = s.r.run(id, arg); }); return done; };
  p.press = async (name) => {
    const b = s.button(name);
    if (!b) throw new Error(`No button “${name}”. There are: ${[...document.querySelectorAll("button")].map((x) => x.getAttribute("aria-label") || x.textContent).join(" | ")}`);
    await p.act(() => b.click());
  };
  return p;
}
