import { describe, expect, it } from "vitest";
import { explainProblem } from "./AiTask";
import { byOwnClock } from "../lib/ai";

describe("what went wrong with an answer", () => {
  it.each([
    ["The answer was cut off. Try again.", "The answer was cut off", "Try again."],
    ["The connection dropped while the answer was coming in. Try again.", "The answer was cut off", "The connection dropped while the answer was coming in. Try again."],
    ["OpenAI took too long to answer. Try again.", "OpenAI didn’t answer", "OpenAI took too long to answer. Try again."],
    ["Couldn’t reach Paperdesk’s server. Check your internet connection and try again.", "Couldn’t reach Paperdesk’s server", "Check your internet connection and try again."],
  ])("“%s” has a title that is true", (message, title, detail) => {
    expect(explainProblem({ code: "network", message })).toMatchObject({ title, detail, retry: true });
  });

  it("says in plain words that one has to sign in again", () => {
    const p = explainProblem({ code: "unauthorized", message: "Sign in to Paperdesk." });
    expect([p.title, p.link!.label]).toEqual(["Please sign in again", "Open Settings"]);
  });

  it("says when the day’s allowance is back by this device’s clock", () => {
    const now = new Date("2026-03-10T15:00:00Z");
    const back = new Date("2026-03-11T00:00:00Z");
    const said = byOwnClock("You've used today's 80 Quick AI answers. The allowance resets at midnight UTC.", now);
    expect(said).not.toContain("UTC");
    expect(said).toContain(`You can ask again${back.toDateString() === now.toDateString() ? "" : " tomorrow"} from ${back.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`);
    expect(byOwnClock("Daily limit is zero.", now)).toBe("Daily limit is zero.");
  });
});
