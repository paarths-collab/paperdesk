// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadBlob } from "../../ui/download";
import type { Drawing } from "./arrange";
import { layout, type Look } from "./diagram";
import { fileName, headOf, paint, pathOf, rectOf, savePicture, sharpness, type Colours } from "./picture";

vi.mock("../../ui/download", () => ({ downloadBlob: vi.fn() }));

const look: Look = { width: 346, size: 16, measure: (t, size) => t.length * size * 0.5 };
const node = (id: string, label: string, note = "") => ({ id, label, note });
const DRAWING: Drawing = {
  kind: "steps", title: "Coming back to the page", says: "",
  nodes: [node("a", "Your mind wanders"), node("b", "You notice it", "That is the hard part."), node("c", "You go back")],
  links: [{ from: "a", to: "b", label: "after a while" }, { from: "b", to: "c", label: "" }],
};
const COLOURS: Colours = { page: "page", ink: "ink", muted: "muted", accent: "accent", box: "box", line: "line", main: "main", edge: "edge" };

/** A pen that remembers what it did, and in what colour. */
function newPen() {
  const texts: { text: string; colour: string; font: string; align: string; direction: string }[] = [], shapes: { how: "fill" | "stroke"; path: string; colour: string }[] = [];
  const pen = {
    fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "butt" as CanvasLineCap, lineJoin: "miter" as CanvasLineJoin, font: "", textAlign: "start" as CanvasTextAlign, direction: "inherit" as CanvasDirection,
    scale: vi.fn(), translate: vi.fn(), fillRect: vi.fn(),
    fill: (p: { d: string }) => { shapes.push({ how: "fill", path: p.d, colour: pen.fillStyle }); },
    stroke: (p: { d: string }) => { shapes.push({ how: "stroke", path: p.d, colour: pen.strokeStyle }); },
    fillText: (text: string) => { texts.push({ text, colour: pen.fillStyle, font: pen.font, align: pen.textAlign, direction: pen.direction }); },
  };
  return { pen, texts, shapes, as: pen as unknown as CanvasRenderingContext2D };
}

beforeEach(() => { vi.stubGlobal("Path2D", class { constructor(public d: string) {} }); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.mocked(downloadBlob).mockClear(); document.body.innerHTML = ""; });

describe("the shapes of a drawing", () => {
  it("rounds the corners of a line, less where it has little room", () => {
    expect(pathOf([[0, 0], [0, 50], [80, 50]], 10)).toBe("M0 0L0 40Q0 50 10 50L80 50");
    expect(pathOf([[0, 0], [0, 4], [80, 4]], 10)).toBe("M0 0L0 2Q0 4 2 4L80 4");
    expect(pathOf([[5, 5], [5, 25]], 10)).toBe("M5 5L5 25");
  });
  it("points an arrow the way its line goes", () => {
    expect(headOf([[10, 0], [10, 40]], 10)).toBe("M6.4 34.9L10 38.5L13.6 34.9");
    expect(headOf([[0, 10], [40, 10]], 10)).toBe("M34.9 6.4L38.5 10L34.9 13.6");
    expect(headOf([[40, 10], [0, 10]], 10)).toBe("M5.1 13.6L1.5 10L5.1 6.4");
  });
  it("never rounds a small box more than it can take", () => {
    expect(rectOf({ x: 0, y: 0, w: 10, h: 6 }, 20)).toBe("M3 0h4a3 3 0 0 1 3 3v0a3 3 0 0 1 -3 3h-4a3 3 0 0 1 -3 -3v0a3 3 0 0 1 3 -3z");
  });
});

describe("a drawing painted for a picture", () => {
  it("has every word once and the colours of the page", () => {
    const plan = layout(DRAWING, look)!, { as, texts, shapes } = newPen();
    paint(as, plan, "Reading, serif", COLOURS);
    const all = texts.map((t) => t.text).join(" ");
    for (const words of ["Your mind wanders", "You notice it", "That is the hard part.", "You go back", "after a while"]) expect(all.split(words)).toHaveLength(2);
    expect(texts.find((t) => t.text === "You notice it")).toMatchObject({ colour: "ink", font: "600 16px Reading, serif" });
    expect(texts.find((t) => t.text === "That is the hard part.")!.colour).toBe("muted");
    expect(shapes.filter((s) => s.how === "fill" && s.colour === "box").length + shapes.filter((s) => s.how === "fill" && s.colour === "main").length).toBeGreaterThanOrEqual(3);
    expect(shapes.some((s) => s.how === "stroke" && s.colour === "muted")).toBe(true);
    expect([...new Set([...texts, ...shapes].map((x) => x.colour))].filter((c) => !(c in COLOURS))).toEqual([]);
  });
});

describe("saving a picture", () => {
  const save = (canvasPen: CanvasRenderingContext2D | null, { blob = new Blob(["x"]), drawing = DRAWING }: { blob?: Blob | null; drawing?: Drawing } = {}) => {
    const made: HTMLCanvasElement[] = [], el = document.createElement("div");
    document.body.append(el);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) { made.push(this); return canvasPen as never; });
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done) => done(blob));
    return { made, done: savePicture(el, layout(drawing, look)!, look, { title: drawing.title, credit: "Drawn by AI from “A text”. It can be wrong.", name: drawing.title || "What helps" }) };
  };
  it("puts the title above it and below it says where it comes from", async () => {
    const { as, texts } = newPen(), { made, done } = save(as);
    expect(await done).toBe(true);
    expect(texts[0]).toMatchObject({ text: "Coming back to the page" });
    expect(texts[texts.length - 1]).toMatchObject({ text: "Drawn by AI from “A text”. It can be wrong." });
    expect(made[0].width).toBeGreaterThan(346 * 2);
    expect(vi.mocked(downloadBlob).mock.calls.map((c) => c[1])).toEqual(["Coming-back-to-the-page.png"]);
    expect(document.querySelectorAll("i")).toHaveLength(0);
  });
  it("writes each line in its own direction, and names the file after the drawing when it has no title", async () => {
    const { as, texts } = newPen(), arabic: Drawing = { ...DRAWING, title: "", nodes: DRAWING.nodes.map((x) => ({ ...x, label: "اقرأ فقرة واحدة فقط.", note: "" })), links: [] };
    expect(await save(as, { drawing: arabic }).done).toBe(true);
    expect(texts.filter((t) => t.text.includes("اقرأ")).map((t) => t.direction)).toEqual(["rtl", "rtl", "rtl"]);
    expect(texts[texts.length - 1]).toMatchObject({ direction: "ltr", align: "left" });
    expect(vi.mocked(downloadBlob).mock.calls.map((c) => c[1])).toEqual(["What-helps.png"]);
  });
  it("says so when the browser can't make one", async () => {
    expect(await save(null).done).toBe(false);
    vi.restoreAllMocks();
    expect(await save(newPen().as, { blob: null }).done).toBe(false);
    expect(downloadBlob).not.toHaveBeenCalled();
  });
  it("stays within what a phone can hold, however tall it is", () => {
    expect(sharpness(400, 600, 1)).toBe(2);
    expect(sharpness(400, 600, 3)).toBe(3);
    for (const [w, h] of [[780, 9000], [400, 30_000]]) { const s = sharpness(w, h, 3); expect(w * h * s * s).toBeLessThanOrEqual(16_000_001); expect(h * s).toBeLessThanOrEqual(16_001); }
  });
  it("names the file after the title, in any script", () => {
    expect(fileName("What helps: you, me & “us”?")).toBe("What-helps-you-me-us");
    expect(fileName("समय का महत्व")).toBe("समय-का-महत्व");
    expect(fileName(" … ")).toBe("drawing");
    expect(fileName("")).toBe("drawing");
    expect(fileName("a ".repeat(100))).toMatch(/^a(-a)+$/);
  });
});
