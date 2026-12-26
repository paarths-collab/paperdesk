// How reading is going: what was understood and what stays, beside how much was read, and what helps.
import { useEffect } from "react";
import { dayKey } from "../../lib/recall";
import type { Route } from "../router";
import { hrefFor } from "../router";
import { DayPage } from "./DayPage";
import "./insights.css";
import { validDay } from "./logic";
import { Overview } from "./Overview";
import { useData } from "./useData";

export default function Insights({ route }: { route: Route }) {
  const data = useData(), asked = route.params.get("day") ?? "", day = validDay(asked) ? asked : "";
  useEffect(() => { document.documentElement.scrollTop = 0; }, [day]);
  if (data instanceof Error) return <main className="wrap page insights"><h1>Insights</h1><p role="alert">Couldn’t read your history. <a href={hrefFor.recovery()}>Open Recovery</a></p></main>;
  return (
    <main className="wrap page insights" aria-busy={!data}>
      {day ? data && <DayPage day={day > dayKey(data.now) ? dayKey(data.now) : day} data={data} /> : <><h1>Insights</h1>{data && <Overview data={data} />}</>}
    </main>
  );
}
