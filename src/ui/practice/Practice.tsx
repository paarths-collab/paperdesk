// Practice: flashcards made while reading are asked again just before they would be forgotten. A couple of minutes, one
// card at a time. #/practice is for today, ?view=all lists every card and ?view=words the words that were looked up.
import { useState } from "react";
import { useLoadedSettings } from "../common";
import { removeSession, saveSession } from "../deps";
import type { Route } from "../router";
import { AllCards } from "./AllCards";
import { Asking } from "./Asking";
import { Done } from "./Done";
import { keepSitting, paramsOf, sessionOf, whichFrom, type Sitting, type Which } from "./sitting";
import { Start } from "./Start";
import "./practice.css";

export default function Practice({ route }: { route: Route }) {
  const view = route.params.get("view");
  return view === "all" || view === "words" ? <AllCards key={view} view={view} params={route.params} /> : <Today which={whichFrom(route.params)} />;
}

/** Before, during and after a sitting. */
function Today({ which }: { which: Which }) {
  const settings = useLoadedSettings(), choice = new URLSearchParams(paramsOf(which)).toString();
  const [s, setSitting] = useState<Sitting | null>(null), [stopped, setStopped] = useState(false), [back, setBack] = useState(false);
  // Another choice in the address means another sitting.
  const [chosen, setChosen] = useState(choice);
  if (chosen !== choice) { setChosen(choice); setSitting(null); }

  const change = (next: Sitting) => {
    setSitting(next); setStopped(false); keepSitting(next);
    if (s && next.steps.length !== s.steps.length) record(next);
  };
  const close = () => { keepSitting(null); setSitting(null); setBack(true); };
  if (!settings) return <main className="wrap page practice" aria-busy="true"><h1>Practice</h1></main>;
  if (!s) return <Start which={which} settings={settings} back={back} onBegin={(next, again) => (again ? setSitting(next) : change(next))} />;
  if (stopped || !s.row.length) return <Done sitting={s} settings={settings} onChange={change} onClose={close} />;
  return <Asking sitting={s} settings={settings} onChange={change} onStop={() => { keepSitting(null); if (s.steps.length) setStopped(true); else close(); }} />;
}

/** Practising counts as time spent well, like reading does. These are only numbers: should they not be saved, the answers still are. */
function record(s: Sitting) {
  const session = sessionOf(s, Date.now());
  void (session.asked ? saveSession(session) : removeSession(session.id)).catch(() => {});
}
