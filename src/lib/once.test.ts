import { beforeEach, describe, expect, it, vi } from "vitest";
const ai = vi.hoisted(() => ({ askData: vi.fn(), askAi: vi.fn(), AiError: class extends Error { constructor(readonly code: string, message: string) { super(message); } } }));
const docs = vi.hoisted(() => new Map<string, { noAi?: true }>());
vi.mock("./db", () => ({ db: () => ({ docs: { get: async (id: string) => docs.get(id) } }) }));
const study = vi.hoisted(() => ({ rows: new Map<string, { data: unknown; by: string }>(), keep: vi.fn() }));
vi.mock("./ai", () => ai);
vi.mock("./study", () => ({ getKept: async (d: string, k: string, key: string) => study.rows.get(`${d}:${k}:${key}`), keep: study.keep }));
import { askOnce, textKey, writeOnce } from "./once";

const DIGEST = { summary: "It keeps minds steady.", points: [], terms: [] };
beforeEach(() => {
  study.rows.clear();
  study.keep.mockReset().mockImplementation(async (d: string, k: string, key: string, data: unknown, by: string) => { study.rows.set(`${d}:${k}:${key}`, { data, by }); });
  ai.askData.mockReset().mockResolvedValue({ data: DIGEST, by: "Test" });
  ai.askAi.mockReset().mockResolvedValue({ text: "In plain words.", modelName: "Test" });
});

describe("asking once", () => {
  it("keeps what it got, and uses that the next time", async () => {
    expect(await askOnce("digest", { docId: "d", key: "0" }, { prompt: "p" })).toEqual({ data: DIGEST, by: "Test", kept: false });
    expect(await askOnce("digest", { docId: "d", key: "0" }, { prompt: "p" })).toEqual({ data: DIGEST, by: "Test", kept: true });
    expect(ai.askData).toHaveBeenCalledTimes(1);
    await askOnce("digest", { docId: "d", key: "1" }, { prompt: "p" });
    await askOnce("digest", { docId: "d", key: "0" }, { prompt: "p" }, true);
    expect(ai.askData).toHaveBeenCalledTimes(3);
  });
  it("asks again when what was kept can't be read", async () => {
    study.rows.set("d:digest:0", { data: { nonsense: 1 }, by: "Old" });
    expect((await askOnce("digest", { docId: "d", key: "0" }, { prompt: "p" })).by).toBe("Test");
  });
  it("still answers when it can't be kept, and passes a failure on", async () => {
    study.keep.mockRejectedValue(new Error("no room"));
    expect((await writeOnce("explain", { docId: "d", key: "9" }, { prompt: "p" })).data).toBe("In plain words.");
    ai.askAi.mockRejectedValue(new Error("limit"));
    await expect(writeOnce("explain", { docId: "d", key: "10" }, { prompt: "p" })).rejects.toThrow("limit");
  });
  it("names a piece of text", () => {
    expect(textKey("one")).toBe(textKey("one"));
    expect(textKey("one")).not.toBe(textKey("two"));
  });
  it("asks nothing about an item that is kept away from the AI, but shows what was made before", async () => {
    docs.set("secret", { noAi: true });
    await expect(askOnce("digest", { docId: "secret", key: "0" }, { prompt: "p" })).rejects.toMatchObject({ code: "away" });
    await expect(writeOnce("explain", { docId: "secret", key: "0" }, { prompt: "p" })).rejects.toMatchObject({ code: "away" });
    expect(ai.askData).not.toHaveBeenCalled();
    expect(ai.askAi).not.toHaveBeenCalled();
    study.rows.set("secret:digest:0", { data: DIGEST, by: "Before" });
    expect((await askOnce("digest", { docId: "secret", key: "0" }, { prompt: "p" })).by).toBe("Before");
  });
  it("shows an answer that stopped at its limit, and doesn't keep it", async () => {
    ai.askAi.mockResolvedValue({ text: "Your eyes go on but", modelName: "Test", incomplete: true });
    expect(await writeOnce("explain", { docId: "d", key: "cut" }, { prompt: "p" })).toEqual({ data: "Your eyes go on but", by: "Test", cut: true, kept: false });
    await writeOnce("explain", { docId: "d", key: "cut" }, { prompt: "p" });
    expect(ai.askAi).toHaveBeenCalledTimes(2);
    expect(study.keep).not.toHaveBeenCalled();
  });
});
