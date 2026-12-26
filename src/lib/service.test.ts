// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { forgetService, noteService, serviceName, voiceName } from "./service";

const OTHER = { name: "Ollama on my computer", openAi: false, webSearch: false, priced: false, voice: "" };
beforeEach(forgetService);

describe("who the AI’s requests go to", () => {
  it("is OpenAI until the server says otherwise", () => {
    expect(serviceName()).toBe("OpenAI");
    noteService({});
    expect(serviceName()).toBe("OpenAI");
  });
  it("is remembered, and forgotten once the server names nothing", () => {
    noteService({ service: OTHER });
    expect(serviceName()).toBe("Ollama on my computer");
    expect(JSON.parse(localStorage.getItem("paperdesk.service")!).service.openAi).toBe(false);
    noteService({});
    expect(serviceName()).toBe("OpenAI");
  });
  it("says who writes recordings down, or nobody", () => {
    expect(voiceName({ name: "OpenAI", openAi: true, webSearch: true, priced: true })).toBe("OpenAI");
    expect(voiceName(OTHER)).toBe("");
    expect(voiceName({ ...OTHER, voice: "your own voice server" })).toBe("your own voice server");
  });
});
