// The end of the setup questions: what would change (when it replaces earlier choices), or what is on now and why.
import { useState } from "react";
import { reasonsFor, type Answers } from "../../lib/profile";
import type { Doc, Settings } from "../../lib/types";
import { findBySource, saveDoc } from "../deps";
import { editions } from "../editions";
import { messageFor } from "../errors";
import { newestUnread, underWay } from "../home/logic";
import { Icon } from "../icons";
import { hrefFor } from "../router";
import { toast } from "../toast";
import type { Change } from "./changes";

/** Before anything of theirs is replaced: from what, to what. `still`: what stays on although its answer was taken back. */
export function Review({ changes, still, switchOff, save, keep }: { changes: Change[]; still: string[]; switchOff(): void; save(): void; keep(): void }) {
  return (
    <>
      {(changes.length > 0 || !still.length) && <p className="setup-lead">{changes.length ? "Everything else stays as you set it." : "Your answers fit the way Paperdesk is set up."}</p>}
      {changes.length > 0 && <dl className="setup-changes">
        {changes.map((c) => <div key={c.name}><dt>{c.name}</dt><dd><span className="sr">from </span>{c.from}<span aria-hidden="true"> → </span><span className="sr"> to </span><b>{c.to}</b></dd></div>)}
      </dl>}
      {still.length > 0 && <div className="setup-still">
        <p>These came with answers you took back, and are still on:</p>
        <ul>{still.map((name) => <li key={name}>{name}</li>)}</ul>
        <button type="button" className="btn" onClick={switchOff}>Switch them off</button>
      </div>}
      <div className="setup-foot">
        <button type="button" className="btn primary" onClick={save}>{changes.length ? "Save changes" : "Done"}</button>
        {changes.length > 0 && <button type="button" className="btn" onClick={keep}>Keep things as they were</button>}
      </div>
    </>
  );
}

/** What is on and why, and straight on to reading. */
export function Summary({ now, answers, docs, leave }: { now: Settings; answers: Answers; docs: Doc[]; leave(href: string): void }) {
  const [busy, setBusy] = useState(false);
  const reasons = reasonsFor(now, answers), item = underWay(docs)[0] ?? newestUnread(docs);
  async function sample() {
    setBusy(true);
    try { leave(hrefFor.read((await findBySource(editions[0].sourceKey) ?? await saveDoc(editions[0])).id)); }
    catch (e) { toast(messageFor(e), true); setBusy(false); }
  }
  return (
    <>
      {reasons.length ? <ul className="setup-reasons">{reasons.map((r) => <li key={r}><Icon name="check" />{r}</li>)}</ul>
        : <p className="setup-lead">Nothing extra was switched on. Just the words on the page.</p>}
      <p className="setup-later"><Icon name="ways" />Change anything later in Ways to read.</p>
      <div className="setup-foot">
        {item
          ? <button type="button" className="btn primary" onClick={() => leave(hrefFor.read(item.id))}>Start reading</button>
          : <button type="button" className="btn primary" disabled={busy} onClick={() => void sample()}>Read a short sample</button>}
        <p>Opens “{(item ?? editions[0]).title}”</p>
        {!item && <button type="button" className="btn" onClick={() => leave(hrefFor.add())}>Add something to read</button>}
        <button type="button" className="btn ghost" onClick={() => leave(hrefFor.bring())}>Bring highlights from Kindle, Kobo and others</button>
        <button type="button" className="btn ghost" onClick={() => leave(hrefFor.home())}>Go to Home</button>
      </div>
    </>
  );
}
