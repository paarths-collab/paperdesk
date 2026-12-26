// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, flush, render } from "../test-utils";
import { takeIncoming } from "../../lib/import/incoming";
import { CloudFiles, deviceOf, driveAddress } from "./CloudFiles";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); });
const config = (body: unknown, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

describe("choosing from a cloud", () => {
  it("shows the device's own window first, and no buttons without keys or a server", async () => {
    config({ dropbox: null, google: null });
    const el = await render(<CloudFiles visible />);
    await flush();
    expect(el.textContent).toContain("your device’s own file window");
    expect(el.textContent).toContain("My file isn’t showing");
    expect(el.textContent).not.toContain("Choose from");
    expect(el.textContent).not.toContain("could read your library");
  });
  it("offers each one that is set up, Google by a plain link with a proof kept in this tab", async () => {
    config({ dropbox: "key", google: "client" });
    const el = await render(<CloudFiles visible />);
    await vi.waitFor(() => expect(el.textContent).toContain("Choose from Dropbox"));
    expect(el.textContent).toContain("that code could read your library on this device");
    const at = new URL([...el.querySelectorAll("a")].find((a) => a.textContent === "Choose from Google Drive")!.href);
    expect(at.origin).toBe("https://accounts.google.com");
    const kept = JSON.parse(sessionStorage.getItem("paperdesk-drive")!) as { state: string; verifier: string };
    expect(at.searchParams.get("state")).toBe(kept.state);
    expect(at.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/drive.file");
    expect(at.searchParams.get("code_challenge")).not.toBe(kept.verifier);
    expect(at.searchParams.has("access_type")).toBe(false);
    // Drawing again doesn't change what an open Google window will be checked against.
    expect(new URL(await driveAddress("client")).searchParams.get("state")).toBe(kept.state);
  });
  it("knows the device in hand", () => {
    expect(deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)", 5)).toBe("iphone");
    expect(deviceOf("Mozilla/5.0 (Macintosh)", 5)).toBe("iphone");
    expect(deviceOf("Mozilla/5.0 (Macintosh)", 0)).toBe("computer");
    expect(deviceOf("Mozilla/5.0 (Linux; Android 14)", 5)).toBe("android");
    expect(deviceOf("Mozilla/5.0 (X11; CrOS x86_64)", 0)).toBe("chromebook");
  });
});

describe("files handed over", () => {
  it("are read once, and dropped after a day", async () => {
    await takeIncoming();
    const db = await new Promise<IDBDatabase>((yes) => { const r = indexedDB.open("paperdesk-incoming", 1); r.onsuccess = () => yes(r.result); });
    const add = (name: string, at: number) => new Promise<void>((yes) => { const t = db.transaction("files", "readwrite"); t.objectStore("files").add({ name, type: "text/plain", blob: new Blob(["x"]), at }); t.oncomplete = () => yes(); });
    await add("new.txt", Date.now());
    await add("old.txt", Date.now() - 2 * 86_400_000);
    db.close();
    expect((await takeIncoming()).map((f) => f.name)).toEqual(["new.txt"]);
    expect(await takeIncoming()).toEqual([]);
  });
});
