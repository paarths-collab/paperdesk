// The setup questions (#/setup): four short steps, each skippable, then what was switched on and why. Nothing is
// saved before the last answer, and nothing the person set themselves is replaced without showing it first.
import { useEffect, useRef, useState } from "react";
import { aidName, aidsFor, changesFor, leftOn, replacesOwn, withAnswers, type Answers } from "../../lib/profile";
import type { Doc, Settings } from "../../lib/types";
import { useLoadedSettings } from "../common";
import { listDocs, setSettings, useLive } from "../deps";
import { messageFor } from "../errors";
import { Icon } from "../icons";
import { hrefFor, navigate, useRoute } from "../router";
import { toast } from "../toast";
import { changesBetween } from "./changes";
import { Review, Summary } from "./End";
import { Looks, Needs, Time, TryIt } from "./Steps";
import "./setup.css";

const TITLES = { needs: "What makes reading hard for you?", look: "Which is easiest to read?", try: "Try it", time: "How much time do you usually have?" };
type Step = keyof typeof TITLES | "end";

// Each step is a place in the browser's history, so the phone's own Back goes one question back. The place knows how
// many steps lie before it: leaving takes them out again, and Back from the next page isn't another question.
const depth = (): number => (history.state as { setup?: number } | null)?.setup ?? 0;
function goTo(step: Step) {
  history.pushState({ setup: depth() + 1 }, "", `${hrefFor.setup()}?step=${step}`);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

export default function Setup() {
  const settings = useLoadedSettings();
  return settings ? <Questions settings={settings} /> : <main className="page setup" aria-busy="true" />;
}

function Questions({ settings }: { settings: Settings }) {
  const [now] = useState(settings); // as it was when the questions began
  const again = now.setupAt > 0;
  const docs = useLive<Doc[] | null>(() => listDocs().catch(() => []), [], null);
  const [answers, setAnswers] = useState<Answers>({ needs: now.needs, look: null, aids: {}, minutes: null });
  const [reached, setReached] = useState<Step[]>(["needs"]);
  const [review, setReview] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const saved = useRef<Partial<Settings>>({}), busy = useRef(false), title = useRef<HTMLHeadingElement>(null);

  const questions: Step[] = ["needs", "look", ...(aidsFor(answers.needs, now).length ? ["try" as const] : []), "time"];
  const asked = useRoute().params.get("step") as Step | null;
  const step = asked && reached.includes(asked) && (asked === "end" || questions.includes(asked)) ? asked : "needs";
  const place = questions.indexOf(step), total = step === "needs" ? 4 : questions.length;

  // Opened in the middle (after a reload): the answers are gone, so it starts from the first question.
  useEffect(() => { if (asked && step === "needs") rewind(hrefFor.setup()); }, []);
  useEffect(() => {
    document.documentElement.scrollTop = 0;
    title.current?.focus({ preventScroll: true });
  }, [step, review]);

  function go(to: Step) {
    setReached((r) => [...r, to]);
    goTo(to);
  }
  /** Goes to another page, taking the steps out of the history. */
  function rewind(href: string) {
    const steps = depth();
    if (!steps) return navigate(href, { replace: true });
    const away = () => {
      window.removeEventListener("popstate", away);
      clearTimeout(waited);
      setLeaving(false);
      navigate(href, { replace: true });
    };
    setLeaving(true);
    window.addEventListener("popstate", away);
    const waited = setTimeout(away, 600); // a browser that lost the earlier places leaves from here
    history.go(-steps);
  }
  async function store(patch: Partial<Settings>): Promise<boolean> {
    if (busy.current) return false;
    busy.current = true;
    try { await setSettings({ ...patch, setupAt: Date.now() }); return true; }
    catch (e) { toast(`Couldn’t save that. ${messageFor(e)}`, true); return false; }
    finally { busy.current = false; }
  }
  /** Saves the answers. What an earlier round of this visit changed and this one doesn't goes back to how it was. */
  async function save(a: Answers): Promise<boolean> {
    const patch = { ...Object.fromEntries(Object.keys(saved.current).map((k) => [k, now[k as keyof Settings]])), ...changesFor(now, a) };
    if (!(await store(patch))) return false;
    saved.current = patch;
    return true;
  }
  async function finish(minutes: number) {
    const all = { ...answers, minutes }, look = again || replacesOwn(now, changesFor(now, all));
    setAnswers(all);
    setReview(look);
    if (look || await save(all)) go("end");
  }
  async function skip() {
    if (again) return rewind(hrefFor.settings("reading"));
    if (!(await store({}))) return;
    toast("You’ll find this in Settings, under Reading");
    rewind(hrefFor.home());
  }

  if (leaving) return <main className="page setup" aria-busy="true" />;
  const props = { now, answers, change: (a: Partial<Answers>) => setAnswers({ ...answers, ...a }), next: () => go(questions[place + 1]) };
  const end = step === "end", changes = end && review ? changesBetween(now, withAnswers(now, answers)) : [];
  const still = end && review ? leftOn(now, answers) : [];
  const switchOff = () => {
    setAnswers({ ...answers, aids: { ...answers.aids, ...Object.fromEntries(still.map((id) => [id, false])) } });
    title.current?.focus(); // the button goes, and the list of what would change takes its place
  };
  return (
    <main className="page setup">
      {(!end || review) && <header>
        {step !== "needs" && <button type="button" className="btn ghost icon" aria-label="Back" onClick={() => history.back()}><Icon name="back" /></button>}
        {!end && <span className="setup-dots" aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} className={i <= place ? "is-on" : undefined} />)}</span>}
        <button type="button" className="btn ghost" onClick={() => void skip()}>{again ? "Cancel" : "Skip setup"}</button>
      </header>}
      <h1 ref={title} tabIndex={-1}>
        {!end && <span className="sr">Step {place + 1} of {total}. </span>}
        {!end ? TITLES[step] : !review ? "You’re all set" : changes.length ? "Here’s what would change" : still.length ? "Some of it is still on" : "Nothing needs to change"}
      </h1>
      {step === "needs" && <Needs {...props} />}
      {step === "look" && <Looks {...props} />}
      {step === "try" && <TryIt {...props} />}
      {step === "time" && <Time {...props} pick={(m) => void finish(m)} />}
      {end && review && <Review changes={changes} still={still.map((id) => aidName(id, now.needs, now))} switchOff={switchOff} save={() => void save(answers).then((ok) => { if (ok) setReview(false); })} keep={() => void skip()} />}
      {end && !review && docs && <Summary now={now} answers={answers} docs={docs} leave={rewind} />}
    </main>
  );
}
