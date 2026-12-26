// #/capture?from=extension&key=…: fetches the page the browser extension holds for this tab (extension/README.md).
import { useEffect, useState } from "react";
import { acceptHandOver, type Captured } from "../capture-logic";
import { Icon } from "../icons";
import { hrefFor, navigate } from "../router";
import type { Outcome } from "./save";
import { useSent } from "./sent";
import { noteOn, Says, Stages, useCapture } from "./Stages";
import { wayOf } from "./ways";

/** Asks this often and this many times: the extension's script may arrive a moment after the app. */
const EVERY = 400, TIMES = 25;

/** What the extension is told: enough for its popup, nothing about the rest of the library. */
const newsOf = (o: Outcome, page: Captured) => (o.state === "failed" ? { state: o.state, note: o.why } : { state: o.state, id: o.doc.id, title: o.doc.title, note: o.state === "saved" ? [noteOn(o.doc, page), o.like?.said].filter(Boolean).join(" ") : "" });

export function FromExtension({ params }: { params: URLSearchParams }) {
  const [{ key, way }] = useState(() => ({ key: params.get("key") || "", way: wayOf(params.get("then")) }));
  const [lost, setLost] = useState(false);
  // The page is kept while the screen is open: its key works only once, so a second try can't ask for it again.
  const [again, setAgain] = useState<{ run(): void }>();
  const { stage, run } = useCapture();
  const sent = useSent();

  useEffect(() => {
    let tries = 0, over = false;
    const say = (note: object) => window.postMessage({ ...note, key }, location.origin);
    const stop = () => { over = true; clearInterval(ping); window.removeEventListener("message", hear); };
    async function take(page: Captured) {
      setAgain({ run: () => void take(page) });
      const outcome = await run(page, way);
      if (!outcome) return;
      // After the last word the extension closes this tab, when it is only here to save something for later.
      const sending = way === "later" && outcome.state === "saved" ? sent(outcome.doc.id) : null;
      say({ type: "paperdesk-result", news: { ...newsOf(outcome, page), more: !!sending } });
      if (sending) { await sending; say({ type: "paperdesk-result", news: { state: "sent" } }); }
    }
    function hear(e: MessageEvent) {
      const answer = acceptHandOver(e, key, { window, origin: location.origin });
      if (!answer || over) return;
      stop();
      // The key works once. Without it in the address, reloading doesn't wait for a page that is gone.
      history.replaceState(history.state, "", hrefFor.capture());
      if (answer === "gone") setLost(true); else void take(answer);
    }
    const ask = () => {
      if (++tries > TIMES) { stop(); setLost(true); } else say({ type: "paperdesk-ready" });
    };
    window.addEventListener("message", hear);
    const ping = setInterval(ask, EVERY);
    ask();
    return stop;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <main className="wrap page capture">
      {lost ? (
        <Says title="The page didn’t arrive" actions={<a className="btn" href={hrefFor.settings("capture")}><Icon name="settings" />Check the extension</a>}>
          <p className="lead">Go back to the page and press the Paperdesk button there once more.</p>
        </Says>
      ) : stage.at === "start" ? <Says title="Getting the page from your browser…" />
        : <Stages stage={stage} onRetry={again?.run} onLeave={() => navigate(hrefFor.library(), { replace: true })} />}
    </main>
  );
}
