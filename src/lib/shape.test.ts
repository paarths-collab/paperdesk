import { describe, expect, it } from "vitest";
import { AI_TASKS, DATA_TASKS } from "./aiTasks";
import { list, one, readShape, schemaOf, text, thing, whole, yes } from "./shape";

const shape = thing({ title: text(5), kind: one("a", "b"), n: whole(0, 3), ok: yes, items: list(thing({ t: text() }), 2) });

describe("shapes for AI data", () => {
  it("become strict schemas: every part required, nothing extra", () => {
    expect(schemaOf(shape)).toEqual({
      type: "object", additionalProperties: false, required: ["title", "kind", "n", "ok", "items"],
      properties: { title: { type: "string" }, kind: { type: "string", enum: ["a", "b"] }, n: { type: "integer" }, ok: { type: "boolean" },
        items: { type: "array", items: { type: "object", additionalProperties: false, properties: { t: { type: "string" } }, required: ["t"] } } },
    });
    // Strict schemas need an object at the top for every task that returns data.
    for (const s of Object.values(DATA_TASKS)) expect(schemaOf(s).type).toBe("object");
    expect(new Set(AI_TASKS).size).toBe(AI_TASKS.length);
  });

  it("clean what came back: trimmed, cut to size, broken list entries left out", () => {
    expect(readShape(shape, { title: "  too long ", kind: "a", n: 2, ok: true, items: [{ t: "one" }, { t: 2 }, "x", { t: "two" }, { t: "three" }], more: 1 }))
      .toEqual({ title: "too l", kind: "a", n: 2, ok: true, items: [{ t: "one" }, { t: "two" }] });
  });

  it("give nothing at all when a part is missing or of the wrong kind", () => {
    const good = { title: "", kind: "a", n: 0, ok: false, items: [] };
    expect(readShape(shape, good)).toEqual(good);
    for (const bad of [{ kind: "c" }, { n: 4 }, { n: 1.5 }, { ok: "yes" }, { items: null }, { title: undefined }]) expect(readShape(shape, { ...good, ...bad })).toBeUndefined();
    expect(readShape(shape, null)).toBeUndefined();
    expect(readShape(shape, [good])).toBeUndefined();
  });
});
