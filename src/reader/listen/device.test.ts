// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeAwake, makeButtons, onApplePhone } from "./device";

const settle = () => new Promise((r) => setTimeout(r));
/** Nobody looks at the page any more, or somebody does again. */
const look = (yes: boolean) => { Object.defineProperty(document, "visibilityState", { value: yes ? "visible" : "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); };
afterEach(() => look(true));

describe("the screen stays on", () => {
  let locks: { release: ReturnType<typeof vi.fn>; end(): void }[] = [], refuse = false;
  const nav = {
    wakeLock: {
      request: async () => {
        if (refuse) throw new DOMException("No", "NotAllowedError");
        const events = new EventTarget(), lock = Object.assign(events, { release: vi.fn(async () => { events.dispatchEvent(new Event("release")); }), end: () => events.dispatchEvent(new Event("release")) });
        locks.push(lock as never);
        return lock;
      },
    },
  } as unknown as Navigator;
  beforeEach(() => { locks = []; refuse = false; });

  it("while it is wanted, and again after the page was hidden", async () => {
    const awake = makeAwake(nav);
    awake.want(true); awake.want(true);
    await settle();
    expect(locks).toHaveLength(1);
    // The browser lets go of it by itself when the page is hidden.
    look(false); locks[0].end();
    await settle();
    look(true);
    await settle();
    expect(locks).toHaveLength(2);
    awake.want(false);
    expect(locks[1].release).toHaveBeenCalled();
    look(true);
    await settle();
    expect(locks).toHaveLength(2);
    awake.stop();
  });

  it("lets go of one that comes after it was wanted", async () => {
    const awake = makeAwake(nav);
    awake.want(true); awake.want(false);
    await settle();
    expect(locks[0].release).toHaveBeenCalled();
    awake.stop();
  });

  it("does without it where the browser can't or won't", async () => {
    refuse = true;
    const awake = makeAwake(nav), other = makeAwake({} as Navigator);
    awake.want(true); other.want(true);
    await settle();
    expect(locks).toHaveLength(0);
    awake.stop(); other.stop();
  });
});

describe("the buttons on headphones and the lock screen", () => {
  const handlers = new Map<string, (() => void) | null>();
  const session = { metadata: null as { title: string } | null, playbackState: "none", setActionHandler: (name: string, fn: (() => void) | null) => { if (name === "seekforward") throw new TypeError("unknown"); handlers.set(name, fn); } };
  const nav = (more: object = {}) => ({ mediaSession: session, userAgent: "Android", platform: "Linux", maxTouchPoints: 5, ...more }) as unknown as Navigator;
  let sounds: { loop: boolean; play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn> }[] = [];
  beforeEach(() => {
    sounds = []; handlers.clear();
    vi.stubGlobal("MediaMetadata", class { title; constructor(o: { title: string }) { this.title = o.title; } });
    vi.stubGlobal("Audio", class { loop = false; play = vi.fn(async () => {}); pause = vi.fn(); removeAttribute = vi.fn(); constructor() { sounds.push(this as never); } });
    URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("say what is read and do what they say, and are given back at the end", () => {
    const b = makeButtons(nav())!, pause = vi.fn();
    b.set("none");
    expect(sounds).toHaveLength(0);
    b.set("playing", "Tea, slowly", "Ann Writer");
    b.does({ pause, seekforward: vi.fn() });
    expect(session).toMatchObject({ metadata: { title: "Tea, slowly" }, playbackState: "playing" });
    expect(sounds[0]).toMatchObject({ loop: true });
    expect(sounds[0].play).toHaveBeenCalledTimes(1);
    handlers.get("pause")!();
    expect(pause).toHaveBeenCalled();
    b.set("paused", "Tea, slowly");
    expect(sounds[0].pause).toHaveBeenCalled();
    expect(session.playbackState).toBe("paused");
    b.stop();
    expect(handlers.get("pause")).toBeNull();
    expect(session).toMatchObject({ metadata: null, playbackState: "none" });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:x");
  });

  it("are left alone on iPhones and iPads, and where there are none", () => {
    const iPhone = nav({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)" }), iPad = nav({ userAgent: "Macintosh", platform: "MacIntel" });
    expect(onApplePhone(iPhone)).toBe(true);
    expect(onApplePhone(iPad)).toBe(true);
    expect(onApplePhone(nav({ userAgent: "Macintosh", platform: "MacIntel", maxTouchPoints: 0 }))).toBe(false);
    expect(makeButtons(iPhone)).toBeNull();
    expect(makeButtons({} as Navigator)).toBeNull();
  });
});
