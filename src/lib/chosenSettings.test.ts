import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, setCurrentUser } from "./db";
import { DEFAULT_MODES, mergeModes } from "./reading";
import { DEFAULT_SETTINGS, getSettings, mergeSettings, setSettings } from "./repo";
import { filesSize, getFile, getSound, putFile, putSound, removeSounds } from "./study";

beforeEach(() => setCurrentUser(`chosen-${crypto.randomUUID()}`));

describe("choices that are left out until made", () => {
  it("leaves settings from before as they were", async () => {
    await db().settings.put({ ...DEFAULT_SETTINGS, size: 24, key: "me" } as never);
    const s = await getSettings();
    expect(s.size).toBe(24);
    for (const k of ["questions", "translateTo", "lookUp", "paidVoice"]) expect(s).not.toHaveProperty(k);
    expect(s.modes).not.toHaveProperty("slowHard");
  });

  it("go with the library, each in its own row, and can be taken back", async () => {
    await setSettings({ questions: [{ id: "a", name: "Cricket", ask: "Explain it with a cricket example", inToolbar: true }], translateTo: "Hindi", lookUp: false, paidVoice: true });
    expect(await getSettings()).toMatchObject({ translateTo: "Hindi", lookUp: false, paidVoice: true, questions: [{ id: "a", inToolbar: true }] });
    expect((await db().outbox.toArray()).map((e) => e.key).sort()).toEqual(["lookUp", "paidVoice", "questions", "translateTo"].map((k) => `kept:library:settings:${k}`));
    await setSettings({ questions: [], translateTo: "", lookUp: true, paidVoice: false });
    expect(await getSettings()).toMatchObject({ questions: [], translateTo: "", lookUp: true, paidVoice: false });
  });

  it("cleans saved questions: twelve at most, none empty, none twice", () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `q${i}`, name: "n".repeat(100), ask: "a" }));
    const out = mergeSettings(DEFAULT_SETTINGS, { questions: [{ id: "x", name: " ", ask: "a" }, many[0], many[0], ...many] }).questions!;
    expect(out).toHaveLength(12);
    expect(new Set(out.map((q) => q.id)).size).toBe(12);
    expect(out[0].name).toHaveLength(60);
  });

  it("switches the slower pace on hard passages on and off", () => {
    const on = mergeModes(DEFAULT_MODES, { slowHard: true });
    expect(on.slowHard).toBe(true);
    expect(mergeModes(on, {}).slowHard).toBe(true);
    expect(mergeModes(on, { slowHard: false })).not.toHaveProperty("slowHard");
  });
});

describe("sound made from an item", () => {
  it("lies beside the original and never takes its place", async () => {
    await putFile({ docId: "d", name: "book.pdf", type: "application/pdf", blob: new Blob(["original"]) });
    await putSound("d", "part-1", new Blob(["sound"], { type: "audio/mpeg" }));
    await putSound("dd", "part-1", new Blob(["other"]));
    expect((await getFile("d"))!.name).toBe("book.pdf");
    expect(await getSound("d", "part-1")).toMatchObject({ type: "audio/mpeg", size: 5 });
    expect((await filesSize()).files).toBe(3);
    await removeSounds("d");
    expect(await getSound("d", "part-1")).toBeUndefined();
    expect(await getSound("dd", "part-1")).toBeDefined();
    expect(await getFile("d")).toBeDefined();
  });
});
