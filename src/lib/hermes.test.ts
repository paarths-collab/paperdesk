// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, setCurrentUser } from "./db";
import { readGrant, revokeGrant } from "./hermesGrants";
import { coachDetails, studyPatterns } from "./hermesLearning";
import { daysLater } from "./recall";
import { normalizeCard } from "./studyRows";
import { allowItem, askCoach, askHermes } from "./hermes";
import type { HermesInput } from "./hermesContract";
import { readHermesMemory, recordHermesFeedback, saveHermesMemory } from "./hermesMemory";
import { DEFAULT_SETTINGS, normalizeDoc, saveDoc, setSettings, updateDoc } from "./repo";
import { addTask } from "./study";
import * as workspace from "./workspace";

const passage = "Make the first practice session ten minutes long.";
const input: HermesInput = { passage, goal: "Start learning piano", memory: "I have a keyboard.", question: "", preferred: "auto" };
const doc = normalizeDoc({ id: "a", title: "Private book", text: passage + " Private continuation.", goal: input.goal });
const action = { kind: "action", title: "Practise a song for ten minutes", why: "A short session is manageable.", quote: "ten minutes", answer: "" };
const card = { ...action, kind: "card", title: "How long should the first session be?", answer: "Ten minutes." };
const brief = {
  insight: "You can get started with ten minutes at the keyboard.", quote: passage,
  challenge: "When would ten minutes be too short?", exercise: "Time a practice session and write down what you managed.", card, action,
};
const ask = (overrides: Partial<HermesInput> = {}, signal = new AbortController().signal) => askCoach(doc, { ...input, ...overrides }, signal);
let requests: RequestInit[], reply: () => Response;

beforeEach(async () => {
  localStorage.clear();
  setCurrentUser(crypto.randomUUID());
  await db().docs.put(doc);
  await saveHermesMemory({ enabled: true, profile: input.memory });
  requests = [];
  reply = () => Response.json(brief);
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    if (url === "/api/ai/usage") return Response.json({});
    expect(url).toBe("/api/hermes");
    requests.push(init);
    return reply();
  }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setCurrentUser(null);
  localStorage.clear();
});

describe("coaching for this reading visit", () => {
  it("sends just the approved fields, receives both suggestions and never saves them automatically", async () => {
    await addTask({ docId: doc.id, text: "Private task" });
    const preview = { ...input, title: doc.title, privateNotes: "Do not send" };
    expect(await ask(preview)).toEqual(brief);
    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe("POST");
    expect(JSON.parse(String(requests[0].body))).toEqual({ ...input, mode: "coach" });
    expect(await db().cards.count()).toBe(0);
    expect(await db().tasks.count()).toBe(1);
  });

  it("treats only a verified brief or an explicit null as a successful completion", async () => {
    reply = () => Response.json(null);
    expect(await ask()).toBeNull();
    reply = () => new Response("not JSON");
    await expect(ask()).rejects.toThrow("verify");
    for (const invalid of [{ ...brief, action: card }, { ...brief, quote: "fabricated" }, { ...brief, card: { ...card, quote: "invented" } }]) {
      reply = () => Response.json(invalid);
      await expect(ask()).rejects.toThrow("verify");
    }
    reply = () => Response.json({ error: "Daily limit reached" }, { status: 429 });
    await expect(ask()).rejects.toThrow("Daily limit reached");
    expect(requests).toHaveLength(6);
  });

  it("stops for selection-only sharing, disabled AI, a changed item lock, deletion or missing sync state", async () => {
    const ai = DEFAULT_SETTINGS.ai;
    await setSettings({ ai: { ...ai, share: "passage" } });
    await expect(ask()).rejects.toThrow("privacy");
    await setSettings({ ai: { ...ai, enabled: false } });
    await expect(ask()).rejects.toThrow("privacy");
    await setSettings({ ai });
    localStorage.setItem("reader:sync-enabled", "1");
    await expect(ask()).rejects.toThrow("privacy");
    localStorage.removeItem("reader:sync-enabled");
    await db().docs.update(doc.id, { noAi: true });
    await expect(ask()).rejects.toThrow("privacy");
    await db().docs.update(doc.id, { noAi: false, deleted: true });
    await expect(ask()).rejects.toThrow("privacy");
    await db().docs.delete(doc.id);
    await expect(ask()).rejects.toThrow("privacy");
    expect(requests).toHaveLength(0);
  });

  it("rechecks the stored goal, profile, feedback, preference and consent", async () => {
    await expect(ask({ passage: "x".repeat(4001) })).rejects.toThrow("4,000");
    await expect(ask({ question: "Unapproved input" })).rejects.toThrow("changed");
    await db().docs.update(doc.id, { goal: "" });
    await expect(ask()).rejects.toThrow("changed");
    await db().docs.put(doc);
    await saveHermesMemory({ preference: "card" });
    await expect(ask()).rejects.toThrow("changed");
    await saveHermesMemory({ preference: "auto", profile: "" });
    await expect(ask()).rejects.toThrow("changed");
    await saveHermesMemory({ profile: input.memory });
    await recordHermesFeedback("card", "helpful");
    await expect(ask({ preferred: "card" })).rejects.toThrow("changed");
    await saveHermesMemory({ enabled: false });
    await expect(ask()).rejects.toThrow("privacy");
    expect(requests).toHaveLength(0);
  });

  it("allows progress updates but rejects stale text, even in a separately stored book", async () => {
    const book = await saveDoc({ ...doc, id: "long", text: doc.text + "x".repeat(210_000) });
    await updateDoc(book.id, { progress: 0.3 });
    const signal = new AbortController().signal;
    expect(await askCoach(book, input, signal)).toEqual(brief);
    await updateDoc(book.id, { text: book.text + " revised" });
    await expect(askCoach(book, input, signal)).rejects.toThrow("changed");
    expect(requests).toHaveLength(1);
  });

  it("rechecks workspace access and aborts before dispatch", async () => {
    const stop = new AbortController();
    const pending = ask({}, stop.signal);
    stop.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    vi.spyOn(workspace, "canOpenWorkspace").mockReturnValue(false);
    await expect(ask()).rejects.toThrow("privacy");
    expect(requests).toHaveLength(0);
  });

  it("discards replies after the account or current visit changes", async () => {
    const stop = new AbortController();
    reply = () => { stop.abort(); return Response.json(brief); };
    await expect(ask({}, stop.signal)).rejects.toMatchObject({ name: "AbortError" });
    reply = () => { setCurrentUser("someone-else"); return Response.json(brief); };
    await expect(ask()).rejects.toThrow("library changed");
  });
});

describe("remembered permission belongs to one saved item", () => {
  async function grant() {
    await allowItem(doc, await readHermesMemory(), 3);
    const current = (await readGrant(db(), doc.id))!;
    expect(current.used).toBe(0);
    expect(JSON.stringify(current)).not.toMatch(/piano|keyboard|ten minutes/i);
    return current.token;
  }

  it("does not make a request until reading, rejects unapproved items, stale tokens and replayed breaks", async () => {
    const token = await grant(), signal = new AbortController().signal;
    expect(requests).toHaveLength(0);
    await expect(askCoach(doc, input, signal, { token: "forged" })).rejects.toThrow("permission");
    await askCoach(doc, input, signal, { token, stop: 48 });
    await expect(askCoach(doc, input, signal, { token, stop: 48 })).rejects.toThrow("already");
    expect(requests).toHaveLength(1);
    expect(String(requests[0].body)).not.toContain(token);
    expect((await readGrant(db(), doc.id))?.used).toBe(1);
    expect((await readGrant(db(), doc.id, daysLater(Date.now(), 1)))?.used).toBe(0);
    await revokeGrant(doc.id);
    await expect(askCoach(doc, input, signal, { token })).rejects.toThrow("permission");
    expect(requests).toHaveLength(1);
  });

  it("reserves one attempt per submission atomically across concurrent tabs", async () => {
    const token = await grant();
    const answers = await Promise.allSettled(Array.from({ length: 5 }, () =>
      askCoach(doc, input, new AbortController().signal, { token })));
    expect(answers.filter(a => a.status === "fulfilled")).toHaveLength(3);
    expect(requests).toHaveLength(3);
    expect((await readGrant(db(), doc.id))?.used).toBe(3);
  });

  it("keeps permission across progress but revokes it for privacy, content, sharing and profile changes", async () => {
    await grant();
    await updateDoc(doc.id, { progress: .45 });
    expect(await readGrant(db(), doc.id)).not.toBeNull();
    await updateDoc(doc.id, { noAi: true });
    expect(await readGrant(db(), doc.id)).toBeNull();
    await expect(grant()).rejects.toThrow("changed");
    await updateDoc(doc.id, { noAi: false });
    await grant();
    await setSettings({ ai: { ...DEFAULT_SETTINGS.ai, share: "passage" } });
    expect(await readGrant(db(), doc.id)).toBeNull();
    await setSettings({ ai: DEFAULT_SETTINGS.ai });
    await grant();
    await saveHermesMemory({ learn: true, shareLearning: true });
    expect(await readGrant(db(), doc.id)).toBeNull();
    await grant();
    await saveHermesMemory({ profile: "Changed" });
    expect(await readGrant(db(), doc.id)).toBeNull();
    await grant();
    await updateDoc(doc.id, { goal: "A new goal" });
    expect(await readGrant(db(), doc.id)).toBeNull();
    expect(requests).toHaveLength(0);
  });

  it("shares only the reviewed summary and rechecks the source before dispatch", async () => {
    const other = { ...doc, id: "other", title: "Other secret" };
    await db().docs.put(other);
    const now = Date.now() - 10;
    await db().cards.bulkPut(["a","b","c"].map(id => normalizeCard({ id, docId: other.id,
      front: "Secret flashcard", updatedAt: now, last: now, history: [{ at: now, grade: "again" }] })));
    await saveHermesMemory({ learn: true });
    await ask();
    expect(JSON.parse(String(requests[0].body))).toMatchObject(input);
    await saveHermesMemory({ shareLearning: true });
    const memory = await readHermesMemory();
    const personalized = coachDetails(memory, await studyPatterns(memory, doc.id));
    await ask(personalized);
    expect(JSON.parse(String(requests[1].body))).toMatchObject({ preferred: "card", memory: expect.stringContaining("Missed 3/3") });
    expect(String(requests[1].body)).not.toMatch(/secret|other/i);
    await updateDoc(other.id, { noAi: true });
    await expect(ask(personalized)).rejects.toThrow("changed");
    expect(requests).toHaveLength(2);
  });
});

it("blocks a manual preview if the underlying source is replaced", async () => {
  await db().docs.put({ ...doc, text: "New text" });
  await expect(askHermes(doc, { personal: true, selected: true, counts: false }, input,
    new AbortController().signal)).rejects.toThrow("changed");
  expect(requests).toHaveLength(0);
});

it("binds remembered permission to the older device-local goal", async () => {
  await db().docs.put({ ...doc, goal: undefined });
  localStorage.setItem("reader:goal:a", input.goal);
  await allowItem(doc, await readHermesMemory(), 3);
  const grant = await readGrant(db(), doc.id);
  await askCoach(doc, input, new AbortController().signal, { token: grant!.token });
  localStorage.setItem("reader:goal:a", "Different");
  await expect(askCoach(doc, input, new AbortController().signal, { token: grant!.token })).rejects.toThrow("changed");
  expect(requests).toHaveLength(1);
});
