// A page saved "for later" from the browser extension is saved in a tab that closes by itself. With Sync on it stays
// a moment longer: until the new item has left for the person's other devices.
import { useEffect, useRef } from "react";
import { useSyncStatus } from "../../lib/autoSync";
import { db } from "../../lib/db";

const LOOK_EVERY = 400, AT_MOST = 20_000;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** → (id) => null when there is nothing to wait for, else a promise for: sent, not possible now, or too slow. */
export function useSent(): (id: string) => Promise<void> | null {
  const status = useSyncStatus();
  const sync = useRef(status);
  useEffect(() => { sync.current = status; }, [status]);

  async function sent(id: string) {
    const end = Date.now() + AT_MOST;
    // An item waits in the outbox until the server has it.
    while (Date.now() < end && !sync.current.error && (await db().outbox.get(`docs:${id}`))) await pause(LOOK_EVERY);
  }
  return (id) => (sync.current.enabled ? sent(id).catch(() => {}) : null);
}
