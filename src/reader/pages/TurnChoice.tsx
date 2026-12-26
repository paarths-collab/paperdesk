// In the reading settings of both looks: scroll or turn pages, on this device.
import { setRolling, setWay, useRolling, useWay } from "./paging";
import "./turn.css";

export function TurnChoice() {
  const way = useWay(), rolling = useRolling();
  return (
    <div className="turn-set">
      <span>Moving on</span>
      <div role="group" aria-label="Moving on">
        <button type="button" aria-pressed={way === "scroll"} onClick={() => setWay("scroll")}>Scroll</button>
        <button type="button" aria-pressed={way === "pages"} onClick={() => setWay("pages")}>Turn pages</button>
        {way === "scroll" && <button type="button" aria-pressed={rolling} onClick={() => setRolling(!rolling)}>Scroll slowly for me</button>}
      </div>
    </div>
  );
}
