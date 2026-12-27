// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Attention } from "../attention";
import { create, type KitApi } from "../kit";
import { installDomStubs } from "../test-env";
import { unitsOf } from "../units";
import { watchParagraphs } from "./checkpoints";

let api: KitApi, tick: () => void, at = 0;
const ready = vi.fn();
const wait = (seconds: number) => { for (let i = 0; i < seconds; i++) tick(); };

beforeEach(() => {
  installDomStubs();
  ready.mockReset(); at = 0;
  document.body.innerHTML = "<article>" + Array.from({ length: 16 }, (_, i) =>
    "<p>Idea " + i + ". " + "Some ideas need a little more time to work through. ".repeat(6) + "</p>").join("") + "</article>";
  api = create({ root: document.querySelector("article")!, docId: "book" });
  watchParagraphs(api, { here: () => at, on: (f: () => void) => { tick = f; return () => {}; } } as Attention, ready);
});
afterEach(() => { api.destroy(); document.body.innerHTML = ""; });

it("stops after four active minutes in a heading-free book, never including the next paragraph", () => {
  const { blocks } = unitsOf(api);
  for (let i = 0; i < 6; i++) {
    at = blocks[i].start;
    wait(40);
  }
  expect(ready).not.toHaveBeenCalled();
  at = blocks[6].start;
  wait(1);
  expect(ready).toHaveBeenCalledExactlyOnceWith(0, blocks[5].end);
  wait(300);
  expect(ready).toHaveBeenCalledTimes(1);
});

it("does not count jumps, backtracking or time on a stationary page", () => {
  wait(4);
  at = unitsOf(api).blocks[10].start;
  wait(300);
  at = unitsOf(api).blocks[12].start;
  wait(2);
  at = 0;
  wait(20);
  expect(ready).not.toHaveBeenCalled();
});
