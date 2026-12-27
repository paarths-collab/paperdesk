// How often flashcards come back and how many a day, a question after a section while reading, and the daily reading goal.
import { DAILY_CHOICES, dailyCount } from "../../lib/daily";
import type { Settings } from "../../lib/types";
import { saveSettings } from "../common";
import { LearnSetting } from "../insights/LearnSetting";
import { HermesSettings } from "./HermesSettings";
import { Choice, Row, Section, Switch } from "./parts";
import "./learning.css";

const PLANS = [["fixed", "After 1, 3, 7 and 30 days"], ["adaptive", "Adapt to me"]] as const;
const PER_DAY = [5, 10, 20, 30, 50, 100];
const GOALS = [0, 5, 10, 15, 20, 30, 45, 60, 90];

export function LearningSection({ settings }: { settings: Settings }) {
  const { recall, goal } = settings, change = (patch: Partial<Settings["recall"]>) => void saveSettings({ recall: { ...recall, ...patch } });
  return (
    <Section id="learning" title="Learning" lead="Flashcards from what you read are asked again just before you would forget them.">
      <Row col name="When flashcards come back" about={recall.plan === "fixed" ? "The same waits for every flashcard." : "Flashcards you know well wait longer. The ones that slip away come back sooner."}>
        <Choice name="When flashcards come back" value={recall.plan} options={PLANS} onPick={(plan) => change({ plan })} />
      </Row>
      <Row name="Most flashcards a day" about="When there are more, they wait for another day.">
        <Amount name="Most flashcards a day" value={recall.perDay} options={PER_DAY} text={(n) => `${n} flashcards`} onPick={(perDay) => change({ perDay })} />
      </Row>
      <Row name="Passages to see again" about="Each day, a few things you marked, on Home and with your highlights.">
        <Amount name="Passages to see again each day" value={dailyCount(settings)} options={DAILY_CHOICES} text={(n) => (n ? `${n} a day` : "Off")} onPick={(daily) => void saveSettings({ daily })} />
      </Row>
      <Row name="A question after each section" about="While you read: one short question about what you just read. You can always skip it.">
        <Switch name="A question after each section" on={recall.questions} onChange={(questions) => change({ questions })} />
      </Row>
      <Row name="Daily reading goal" about="Something to aim for on a good day. Missing it is fine.">
        <Amount name="Daily reading goal" value={goal.minutes} options={GOALS} text={(n) => (n ? `${n} ${n === 1 ? "minute" : "minutes"}` : "No goal")} onPick={(minutes) => void saveSettings({ goal: { minutes } })} />
      </Row>
      <LearnSetting />
      <HermesSettings settings={settings} />
    </Section>
  );
}

/** A number from a short list. One that was set in another way stays in the list, so it isn't changed by looking at it. */
function Amount({ name, value, options, text, onPick }: { name: string; value: number; options: readonly number[]; text(n: number): string; onPick(n: number): void }) {
  const all = options.includes(value) ? options : [...options, value].sort((a, b) => a - b);
  return <select className="set-amount" aria-label={name} value={value} onChange={(e) => onPick(Number(e.target.value))}>{all.map((n) => <option key={n} value={n}>{text(n)}</option>)}</select>;
}
