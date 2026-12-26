import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setCurrentUser } from "./db";
import { listHearts, setHeart, takeOverHearts } from "./hearts";

let n = 0;
beforeEach(() => {
  setCurrentUser(`hearts-${Date.now()}-${n++}`);
  const held = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => held.get(k) ?? null, setItem: (k: string, v: string) => void held.set(k, v), removeItem: (k: string) => void held.delete(k) });
});

describe("hearts", () => {
  it("are set and taken back", async () => {
    await setHeart("doc:a", true);
    await setHeart("edition:alone", true);
    await setHeart("doc:a", false);
    expect(await listHearts()).toEqual(["edition:alone"]);
  });

  it("are taken over from the old list once, without bringing back one that was taken back since", async () => {
    await setHeart("doc:gone", true);
    await setHeart("doc:gone", false);
    localStorage.setItem("reader:home-likes", JSON.stringify(["doc:a", "doc:gone", 7]));
    await takeOverHearts();
    expect(await listHearts()).toEqual(["doc:a"]);
    expect(localStorage.getItem("reader:home-likes")).toBeNull();
    await setHeart("doc:a", false);
    await takeOverHearts();
    expect(await listHearts()).toEqual([]);
  });
});
