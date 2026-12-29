// @vitest-environment jsdom
// The picked passage always arrives: it goes first, and the server spends its one budget in that order
// (worker/ai.ts). Put together as the Ask tab does it (AskTab.tsx).
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseAiInput } from "../../worker/ai";
import { articleContext } from "../lib/aiContext";
import { linesOf, materialFor } from "./ask/material";
import { create, type KitApi } from "./kit";
import { installDomStubs } from "./test-env";

// worker/ai.ts is only asked how it shares out its budget; its database can't be loaded beside a page.
vi.mock("../../worker/postgres", () => ({}));

const LATE = "The deepest urge in human nature is the desire to be important.";
/** Numbered sentences, so every part of the text can be told apart. */
const filler = (n: number, from = 0) => {
  let s = "";
  for (let i = from; s.length < n; i++) s += `Sentence number ${i} says something. `;
  return s.slice(0, n);
};
const paragraphs = (text: string) => text.match(/[\s\S]{1,900}(?= |$)/g)!.map((p) => `<p>${p}</p>`).join("");
const BOOK = paragraphs(filler(90_000)) + `<p>${LATE}</p>` + paragraphs(filler(10_000, 90_000));
const ROOM = 58_000; // AskTab.tsx

let api: KitApi | null = null;
afterEach(() => { api?.destroy(); api = null; document.body.innerHTML = ""; });
function open(html: string): KitApi {
  installDomStubs();
  const root = document.createElement("article");
  root.innerHTML = html;
  document.body.append(root);
  return (api = create({ root }));
}
async function ask(o: { passage: string; at: number; goal?: string; history?: { role: string; text: string }[]; question?: string }) {
  const prompt = o.question ?? "q".repeat(4_000), history = o.history ?? [];
  const context = articleContext("all", { title: "Book", text: "", passage: { text: o.passage, section: "Part One" }, ...(o.goal ? { goal: o.goal } : {}) });
  const used = prompt.length + history.reduce((n, h) => n + h.text.length, 0) + context.reduce((n, c) => n + c.text.length, 0);
  const sent = await materialFor({ api: api!, lines: linesOf(api!), share: "all", title: "Book", question: prompt, at: 0, passageAt: o.at, sections: api!.sections(), budget: ROOM - used });
  return parseAiInput({ task: o.goal ? "goal" : "ask", prompt, context: [...context, ...sent.context], history }).context;
}
const all = (items: { text: string }[]) => items.map((c) => c.text).join("\n");

describe("the picked passage in Ask AI", () => {
  it("late in a long book reaches the server whole and first, with the text around it and the goal", async () => {
    const at = open(BOOK).text().indexOf(LATE);
    const history = [1, 2, 3].map(() => ({ role: "user", text: "h".repeat(8_000) }));
    for (const goal of [undefined, "Learn to listen"]) {
      const sent = await ask({ passage: LATE, at, goal, history });
      expect(sent[0]).toEqual({ label: "Selected passage", title: "Part One", text: LATE });
      if (goal) expect(sent[1].text).toBe(goal);
      expect(sent.at(-1)!.text).toContain(LATE);
    }
  });

  it("a very long selection still comes first, and everything together stays within the room there is", async () => {
    const text = open(BOOK).text(), passage = text.slice(30_000, 80_000);
    const sent = await ask({ passage, at: 30_000, question: "What is this?" });
    expect(sent[0].label).toBe("Selected passage");
    expect(sent[0].text.startsWith(passage.slice(0, 10_000))).toBe(true);
    expect(sent.reduce((n, c) => n + c.text.length, 0)).toBeLessThanOrEqual(ROOM + 200);
  });

  it("of a repeated word, sends what is around the copy that was selected", async () => {
    const k = open(paragraphs(filler(50_000)) + "<p>FIRST candour</p>" + paragraphs(filler(50_000, 2_000)) + "<p>SECOND candour</p>" + paragraphs(filler(50_000, 4_000)));
    const at = k.text().indexOf("SECOND candour") + "SECOND ".length;
    const sent = await ask({ passage: "candour", at, question: "What does it mean?" });
    expect(all(sent)).toContain("SECOND candour");
  });

  it("sends a short article whole and calls it the article", async () => {
    const at = open(`<p>Before. ${LATE} After.</p>`).text().indexOf(LATE);
    const sent = await ask({ passage: LATE, at, question: "Why?" });
    expect(sent.map((c) => c.label)).toEqual(["Selected passage", "Article"]);
    expect(sent[1].text).toContain(`Before. ${LATE} After.`);
  });

  it("never cuts an emoji in half", async () => {
    for (const text of [LATE, `${LATE}!`]) {
      const at = open(`<p>${"🙂".repeat(30_000)}${text}${"🙂".repeat(30_000)}</p>`).text().indexOf(text);
      for (const c of await ask({ passage: text, at, question: "Why?" })) expect(c.text).not.toMatch(/\p{Surrogate}/u);
      api!.destroy(); api = null; document.body.innerHTML = "";
    }
  });
});
