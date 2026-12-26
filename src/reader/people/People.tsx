// Who is who, only as far as has been read (command "who", sheets "who" and "people"). Names come from the text itself;
// what the AI knows is added when it is asked. Nothing from beyond the place read is counted, listed or hinted at,
// unless they say they have read it before.
import { useEffect, useMemo, useRef, useState } from "react";
import { askData } from "../../lib/ai";
import { keyTerms } from "../../lib/gist";
import { appearsWith, byHand, findPeople, join, mentionsOf, nameKey, standsFor, tellingPassages, type ByHand, type Person, type Span } from "../../lib/people";
import { fold } from "../../lib/search";
import { useService } from "../../lib/service";
import { getKept, keep } from "../../lib/study";
import { wordsOf } from "../../lib/words";
import { AiBy, AiProblem, AiWait, useAiTask } from "../../ui/AiTask";
import { ShowMore } from "../../ui/common";
import { useAiHelp } from "../aiHelp";
import { readSoFar } from "../passage";
import { Diagram } from "../rescue/Diagram";
import { useCommand, usePassageAction, useReader } from "../reader";
import { Sheet, Toggle } from "../sheet";
import { Icon } from "../shared";
import { unitsOf } from "../units";
import { absorb, asOf, knownSoFar, loadCharacters, NOBODY, PROMPT, saveCharacters, sizes, stepEnd, STEPS, toAsk, type Characters } from "./known";
import "./people.css";

interface Setup extends ByHand { all: boolean; reach: number }
const PLAIN: Setup = { all: false, reach: 0, joins: [], apart: [] };
/** The names of the last item looked at, so that opening the sheet again is at once. */
let memory: { docId: string; upTo: number; text: string; people: Person[] } | null = null;

export function People() {
  const r = useReader(), { api } = r;
  const [about, setAbout] = useState<{ name: string; end: number } | null>(null);
  const open = (name: string, end: number) => { setAbout({ name, end }); r.setSheet("who"); };
  const named = (start: number, end: number) => api!.text().slice(start, end).replace(/\s+/g, " ").replace(/^[^\p{L}]+|[^\p{L}\p{M}.]+$|[’']s$/gu, "").trim();
  useCommand("who", ({ offset, end, text }) => {
    if (!api) return false;
    const name = text?.trim() || (offset !== undefined && end !== undefined ? named(offset, end) : "");
    if (name && name.length <= 60) open(name, end ?? 0);
    else { setAbout(null); r.setSheet("people"); }
  });
  usePassageAction({ id: "who", label: "Who is this?", icon: "person", title: "Who is this, as far as you’ve read", more: true, run: (a) => { const name = api ? named(a.start, a.end) : ""; if (name && name.length <= 60) open(name, a.end); else r.toast("Select just the name."); } }, 23);
  if (!api || (r.sheet !== "who" && r.sheet !== "people")) return null;
  return <Cast about={r.sheet === "who" ? about : null} seen={about?.end ?? 0} onOpen={(name) => open(name, about?.end ?? 0)} />;
}

function Cast({ about, seen, onOpen }: { about: { name: string; end: number } | null; seen: number; onOpen(name: string): void }) {
  const r = useReader(), api = r.api!, { doc } = r;
  const units = useMemo(() => unitsOf(api), [api]), text = api.text(), blocks: Span[] = units.blocks;
  const [setup, setSetup] = useState<Setup | null>(null), [here] = useState(() => Math.max(readSoFar(r), seen)), [steady] = useState(() => r.attention?.steady() ?? 0);
  const [people, setPeople] = useState<Person[] | null>(null), [ai, setAi] = useState<Characters>(NOBODY);

  useEffect(() => {
    let live = true;
    void (async () => {
      const [kept, told] = await Promise.all([getKept<Setup>(doc.id, "characters", "setup").catch(() => undefined), loadCharacters(doc.id).catch(() => NOBODY)]);
      if (!live) return;
      const old = { ...PLAIN, ...kept?.data };
      // Only a place they have read steadily is remembered: a glance further on isn't.
      const block = units.blockAt(steady), reach = Math.max(old.reach, block && steady > block.start ? block.end : steady);
      setSetup({ ...old, reach });
      setAi(told);
      if (reach > old.reach) void keep(doc.id, "characters", "setup", { ...old, reach }).catch(() => {});
    })();
    return () => { live = false; };
  }, [doc.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = !!doc.done || !!setup?.all;
  const upTo = !setup ? 0 : all ? text.length : Math.min(text.length, Math.max(here, setup.reach));
  useEffect(() => {
    if (!upTo) { if (setup) setPeople([]); return; }
    if (memory?.docId === doc.id && memory.upTo === upTo && memory.text === text) { setPeople(memory.people); return; }
    const stop = new AbortController();
    setPeople(null);
    findPeople(text, blocks, upTo, units.lang, stop.signal).then((found) => { memory = { docId: doc.id, upTo, text, people: found }; setPeople(found); }, () => {});
    return () => stop.abort();
  }, [doc.id, upTo, !!setup]); // eslint-disable-line react-hooks/exhaustive-deps

  const told = useMemo(() => asOf(ai, upTo), [ai, upTo]);
  /** The names from the text, joined as the AI and the person say they belong. */
  const cast = useMemo(() => {
    if (!people || !setup) return null;
    const list = people.map((p) => ({ ...p, also: [...p.also], mentions: [...p.mentions] }));
    for (const t of told) {
      const own = [t.name, ...t.also];
      // A name the text never writes as the AI does (a fuller one, another grammatical case) is found by what stands for it.
      const stand = own.some((n) => mentionsOf(text, [n], upTo).length) ? []
        : standsFor(text, t.name, upTo).filter((n) => !told.some((o) => o !== t && [o.name, ...o.also].some((m) => nameKey(m) === nameKey(n))));
      const names = [...own, ...stand].map(nameKey);
      const mine = list.filter((p) => [p.name, ...p.also].some((n) => names.includes(nameKey(n))));
      // What was paid for is listed even when no mention of it can be counted.
      if (!mine.length) { list.push({ name: t.name, also: t.also, mentions: mentionsOf(text, [...own, ...stand], upTo) }); continue; }
      mine.slice(1).forEach((p) => { join(mine[0], p); list.splice(list.indexOf(p), 1); });
      if (stand.length) { mine[0].also = [...new Set([mine[0].name, ...mine[0].also])].filter((n) => n !== t.name); mine[0].name = t.name; }
    }
    return byHand(list, text, upTo, setup);
  }, [people, told, setup, upTo]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (patch: Partial<Setup>) => {
    const next = { ...setup!, ...patch };
    setSetup(next);
    keep(doc.id, "characters", "setup", next).catch(() => r.toast("That couldn’t be saved.", true));
  };
  const saidOf = (p: Person) => told.find((t) => [t.name, ...t.also].some((n) => [p.name, ...p.also].some((m) => nameKey(m) === nameKey(n))));
  if (about) return <One name={about.name} cast={cast} blocks={blocks} upTo={upTo} all={all} by={ai.by} saidOf={saidOf} onOpen={onOpen} change={change} setup={setup} />;
  return <All cast={cast} blocks={blocks} upTo={upTo} setup={setup} ai={ai} setAi={setAi} saidOf={saidOf} onOpen={onOpen} change={change} />;
}

type Said = ReturnType<typeof asOf>[number] | undefined;

function All({ cast, blocks, upTo, setup, ai: data, setAi, saidOf, onOpen, change }: {
  cast: Person[] | null; blocks: Span[]; upTo: number; setup: Setup | null; ai: Characters; setAi(d: Characters): void; saidOf(p: Person): Said; onOpen(name: string): void; change(p: Partial<Setup>): void;
}) {
  const r = useReader(), api = r.api!, { doc } = r, help = useAiHelp(), task = useAiTask<Characters>();
  const [query, setQuery] = useState(""), [shown, setShown] = useState(60), [none, setNone] = useState(false);
  const terms = useMemo(() => {
    if (!cast || !upTo) return [];
    const names = new Set(["mr", "mrs", "miss", "dr", "sir", "lady", "lord", ...cast.flatMap((p) => [p.name, ...p.also]).flatMap((n) => fold(n).split(" "))]);
    return keyTerms(wordsOf(api.root, Math.max(0, upTo - 60_000), upTo), 16, unitsOf(api).lang).filter((t) => !fold(t).split(" ").some((w) => names.has(w))).slice(0, 10);
  }, [cast, upTo]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = fold(query.trim());
  const found = (cast ?? []).filter((p) => !q || [p.name, ...p.also].some((n) => fold(n).includes(q)));

  const part = help.share === "part", { text: size, known: room } = sizes(part, useService().contextChars);
  const asks = toAsk(data, api.text(), upTo, size, part), can = help.ready && help.share !== "passage";
  const steps = Math.min(STEPS, asks.reduce((n, [a, b]) => n + Math.ceil((b - a) / size), 0));
  const tell = () => void task.run(async (signal) => {
    setNone(false);
    // `tried` moves on even where nothing could be used, so that one press never asks about the same part twice.
    let now = data, by = data.by, tried = data.sent, used = false;
    for (let i = 0; i < (part ? 1 : STEPS); i++) {
      const [gap] = toAsk({ ...now, sent: tried }, api.text(), upTo, size, part);
      if (!gap) break;
      const [from, end] = gap, to = stepEnd(blocks, from, end, size);
      const out = await askData("characters", { prompt: PROMPT, context: [...knownSoFar(now, to, room), ...help.context({ text: wordsOf(api.root, from, to), at: 0 })], signal });
      by = out.by;
      tried = [...tried, [from, to]];
      const next = absorb(now, out.data, api.text(), to, by, { from, blocks });
      if (next === now) continue;
      used = true;
      setAi((now = next));
      await saveCharacters(doc.id, now).catch(() => {});
    }
    setNone(!used && !signal.aborted);
    return { data: now, by };
  });

  // Up to twelve people, those who matter most, and only the links between them.
  const drawn = useMemo(() => {
    const told = (cast ?? []).flatMap((p) => { const t = saidOf(p); return t ? [{ p, t }] : []; }).slice(0, 12);
    const idOf = (name: string) => told.findIndex((x) => [x.p.name, ...x.p.also].some((n) => nameKey(n) === nameKey(name)));
    const links: { from: string; to: string; label: string }[] = [];
    told.forEach((x, i) => x.t.links.forEach((l) => {
      const to = idOf(l.name), pair = [String(i), String(to)];
      if (to >= 0 && to !== i && !links.some((m) => pair.includes(m.from) && pair.includes(m.to))) links.push({ from: pair[0], to: pair[1], label: l.how });
    }));
    const nodes = told.flatMap((x, i) => (links.some((l) => l.from === String(i) || l.to === String(i)) ? [{ id: String(i), label: x.p.name, note: "" }] : []));
    return links.length ? { kind: "map" as const, title: "Who belongs to whom", says: "As far as you’ve read.", links, nodes } : null;
  }, [cast, data, upTo]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Sheet id="people" title="Who is who" at="side" lead={setup?.all || doc.done ? "From the whole text." : "Only as far as you’ve read."}>
      {!cast ? <AiWait>Looking for names…</AiWait> : (
        <>
          {cast.length > 8 && <input type="search" className="rx-field" aria-label="Search the names" placeholder="Search the names" value={query} onChange={(e) => { setQuery(e.target.value); setShown(60); }} />}
          {!cast.length && <p className="rx-note">No names found yet. To ask about one, select it in the text and press “Who is this?”.</p>}
          <ul className="pp-list">
            {found.slice(0, shown).map((p) => (
              <li key={p.name}><button type="button" onClick={() => onOpen(p.name)}><b>{p.name}</b><small>{saidOf(p)?.who ?? (p.also.length ? `Also ${p.also.join(", ")}` : p.mentions.length === 1 ? "Once" : `${p.mentions.length} times`)}</small></button></li>
            ))}
          </ul>
          {found.length > shown && <ShowMore left={found.length - shown} onMore={(every) => setShown(every ? found.length : shown + 60)} />}
          {data.by && saidOfAny(cast, saidOf) && <AiBy by={data.by} />}
          {none && task.state === "done" && <p className="rx-note" role="status">Nothing in the AI’s answer could be checked against what you’ve read, so none of it is shown. You can ask again.</p>}
          {task.state === "asking" && <AiWait onStop={task.stop}>Reading what you’ve read…</AiWait>}
          {task.state === "failed" && <AiProblem error={task.error} onRetry={tell} />}
          {task.state !== "asking" && upTo > 0 && (can
            ? steps > 0 && <div className="pp-ask"><button type="button" className="rx-btn is-main" onClick={tell}><Icon name="sparkles" />Tell me who they are</button><p className="rx-note">{`About ${steps} ${steps === 1 ? "AI answer" : "AI answers"}. ${part && upTo > size ? "About the last two pages you read are sent." : "What you’ve read is sent."}`}</p></div>
            : <p className="rx-note">{help.ready ? "Your settings send only words you select, so the AI can’t list the people." : `${help.why} The names above come from the text itself.`}</p>)}
          {drawn && <Diagram drawing={drawn} credit={`${doc.title} · written by AI`} lang={unitsOf(api).lang} />}
          {terms.length > 0 && (
            <>
              <h3 className="pp-h">Words that keep coming</h3>
              <ul className="pp-terms">{terms.map((t) => <li key={t}><button type="button" className="rx-btn" onClick={() => onOpen(t)}>{t}</button></li>)}</ul>
            </>
          )}
          <Toggle name="I’ve read this before" about="Shows everyone, to the end. It may give things away." on={!!setup?.all} onChange={(on) => change({ all: on })} />
        </>
      )}
    </Sheet>
  );
}
const saidOfAny = (cast: Person[], saidOf: (p: Person) => Said) => cast.some((p) => saidOf(p));

function One({ name, cast, blocks, upTo, all, by, saidOf, onOpen, change, setup }: {
  name: string; cast: Person[] | null; blocks: Span[]; upTo: number; all: boolean; by: string; saidOf(p: Person): Said; onOpen(name: string): void; change(p: Partial<Setup>): void; setup: Setup | null;
}) {
  const r = useReader(), api = r.api!, text = api.text();
  const person = useMemo(() => {
    if (!cast) return null;
    const known = cast.find((p) => [p.name, ...p.also].some((n) => nameKey(n) === nameKey(name)));
    return known ?? { name, also: [], mentions: mentionsOf(text, [name], upTo) };
  }, [cast, name, upTo]); // eslint-disable-line react-hooks/exhaustive-deps
  const passages = useMemo(() => (person ? tellingPassages(text, blocks, person.mentions, upTo, unitsOf(api).lang) : []), [person, upTo]); // eslint-disable-line react-hooks/exhaustive-deps
  const others = person && cast ? appearsWith(person, cast, blocks) : [];
  const said = person ? saidOf(person) : undefined;
  const go = (s: Span) => { r.setSheet(null); api.revealRange(s.start, s.end); };
  const back = useRef<HTMLButtonElement>(null);
  const n = person?.mentions.length ?? 0, first = person?.mentions[0], last = person?.mentions[n - 1];
  return (
    <Sheet id="who" title={person?.name ?? name} at="side" lead={all ? "From the whole text." : "Only as far as you’ve read."}>
      {!person ? <AiWait>Looking…</AiWait> : (
        <>
          {person.also.length > 0 && <p className="rx-note">Also: {person.also.join(", ")}</p>}
          {said && <><p className="pp-who">{said.who}</p>{said.quote && <p className="rx-note">From the text: <q dir="auto">{said.quote}</q></p>}{said.links.length > 0 && <ul className="pp-links">{said.links.map((l) => <li key={l.name}>{l.name}: {l.how}</li>)}</ul>}<AiBy by={by} /></>}
          {!n ? <p className="rx-note">Not named {all ? "in this text" : "in what you’ve read"}.</p> : (
            <p className="pp-times">
              Named {n === 1 ? "once" : `${n} times`}{all ? "" : " so far"}.
              <span><button type="button" className="rx-btn" onClick={() => go(first!)}>First time</button>{n > 1 && <button type="button" className="rx-btn" onClick={() => go(last!)}>{all ? "Last time" : "Latest"}</button>}</span>
            </p>
          )}
          {others.length > 0 && <><h3 className="pp-h">Appears with</h3><ul className="pp-terms">{others.map((o) => <li key={o}><button type="button" className="rx-btn" onClick={() => onOpen(o)}>{o}</button></li>)}</ul></>}
          {passages.length > 0 && <><h3 className="pp-h">In the text</h3><ul className="pp-list">{passages.map((p) => <li key={p.start}><button type="button" className="pp-quote" onClick={() => go(p)}>{p.text}</button></li>)}</ul></>}
          {setup && cast && n > 0 && (
            <details className="pp-hand">
              <summary>Join or split names</summary>
              {cast.length > 1 && (
                <label>The same person as
                  <select className="rx-field" value="" onChange={(e) => { if (e.target.value) change({ joins: [...setup.joins, [person.name, e.target.value]], apart: setup.apart.filter((a) => nameKey(a) !== nameKey(e.target.value)) }); }}>
                    <option value="">Choose a name</option>
                    {cast.filter((p) => p.name !== person.name).slice(0, 80).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                  </select>
                </label>
              )}
              {person.also.map((a) => <button key={a} type="button" className="rx-btn" onClick={() => change({ apart: [...setup.apart, a], joins: setup.joins.map((g) => g.filter((x) => nameKey(x) !== nameKey(a))).filter((g) => g.length > 1) })}>“{a}” is someone else</button>)}
            </details>
          )}
          <button ref={back} type="button" className="rx-btn" onClick={() => r.setSheet("people")}><Icon name="people" />Everyone</button>
        </>
      )}
    </Sheet>
  );
}
