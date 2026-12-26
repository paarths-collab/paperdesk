import { startAutoSync } from "./lib/autoSync";
import { createRoot } from "react-dom/client";
import "./styles.css";
import "./ui/dashboard.css";
import "./ui/feed.css";
import "./touch.css";
import { App } from "./App";
import { highlightVarsCss } from "./lib/palette";
import { registerServiceWorker } from "./ui/pwa";
import { WorkspaceBoundary } from "./ui/WorkspaceBoundary";
import { useEffect } from "react";
import { AccessGate } from "./ui/SignIn";
import { startTypefaces } from "./reader/typefaces";
import { startMissingPictures } from "./reader/missingPictures";
import { clearLegacyAccess } from "./lib/workspace";
import { migratePreviousLibrary, requestPersistentStorage, startRecovery } from "./lib/recovery";
import { recoverInterruptedRecordings } from "./lib/dictation";
import { db } from "./lib/db";
import { takeOverHearts } from "./lib/hearts";
import { moveLongTexts } from "./lib/content";
import { startPictures } from "./lib/pictureKeeper";
import { toast } from "./ui/toast";
import { startLetterBox } from "./lib/inboxKinds";
import { sharedRoute } from "./ui/capture-logic";
import { raiseStyles } from "./ui/raiseStyles";

startTypefaces();
startMissingPictures();
clearLegacyAccess();
// "/?share-url=…" from the phone's share menu (public/manifest.webmanifest) becomes a place in the app.
const shared = sharedRoute(location.search);
if (shared) history.replaceState(null, "", location.pathname + shared);
let started = false;
function startWorkspace() {
  if (started) return;
  started = true;
  // Recovery and the legacy-library copy are independent: a failure of one must not stop the other.
  try { startRecovery((message) => toast(message, true)); } catch { /* snapshots are a safety net, never a reason to stop the app */ }
  void migratePreviousLibrary()
    .then((r) => { if (r && r.warning) toast(r.warning, true); }, () => toast("The previous library couldn't be copied. It is still intact on this device.", true))
    // Once things have settled: ask to keep this library when storage runs low, and rescue a cut-off recording.
    .finally(() => { void takeOverHearts().catch(() => { /* the old list stays, for next time */ }); startAutoSync(); startPictures(); startLetterBox((text, action) => toast(text, false, action)); void requestPersistentStorage(); setTimeout(() => void moveLongTexts(db()).catch(() => { /* tried again next time */ }), 15_000); void recoverInterruptedRecordings().then((n) => { if (n) toast("A voice recording that was cut off was recovered. Find it in Recovery.", false); }, () => {}); });
}

function Workspace() {
  useEffect(startWorkspace, []);
  return <WorkspaceBoundary><App /></WorkspaceBoundary>;
}

raiseStyles();
const hlStyle = document.createElement("style");
hlStyle.textContent = highlightVarsCss();
document.head.append(hlStyle);
createRoot(document.getElementById("root")!).render(<AccessGate><Workspace /></AccessGate>);

// Offline support and the "Update available" prompt, in the built app only (a worker would cache dev files).
if (import.meta.env.PROD) registerServiceWorker();
