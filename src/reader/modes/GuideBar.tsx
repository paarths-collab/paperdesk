// The small bar of dynamic highlighting: back, move by itself or wait, on, how fast, and off. It is there all the
// time while someone reads, so it is one quiet row and says as little as it can.
import { useState } from "react";
import { InDock } from "../dock";
import { Icon } from "../shared";

export interface GuideBarProps {
  moving: boolean;
  wpm: number;
  onStep(by: 1 | -1): void;
  onToggle(): void;
  /** Changes the speed and returns the new one. */
  onSpeed(by: 1 | -1): number;
  onOff(): void;
}

export function GuideBar({ moving, wpm, onStep, onToggle, onSpeed, onOff }: GuideBarProps) {
  // Said out loud only when it was changed here; the keys show a message of their own.
  const [said, setSaid] = useState("");
  const change = (by: 1 | -1) => setSaid(`${onSpeed(by)} words a minute`);
  return (
    <InDock place="guide">
      <div className="rx-bar rm-bar" role="group" aria-label="Dynamic highlighting">
        <button type="button" aria-label="Previous" title="Previous (K)" onClick={() => onStep(-1)}><Icon name="back" /></button>
        <button type="button" className="rm-play" aria-label={moving ? "Pause" : "Move on by itself"} title={moving ? "Pause" : "Move on by itself"} onClick={onToggle}><Icon name={moving ? "pause" : "play"} /></button>
        <button type="button" aria-label="Next" title="Next (J)" onClick={() => onStep(1)}><Icon name="back" className="rm-flip" /></button>
        <span className="rm-speed">
          <button type="button" aria-label="Slower" title="Slower ([)" onClick={() => change(-1)}><Sign /></button>
          <span className="rx-say" title="Words a minute"><span aria-hidden="true">{wpm}/min</span><span className="rm-sr">{wpm} words a minute</span></span>
          <button type="button" aria-label="Faster" title="Faster (])" onClick={() => change(1)}><Sign plus /></button>
        </span>
        <button type="button" className="rm-off" aria-label="Turn off dynamic highlighting" title="Turn off" onClick={onOff}><Icon name="x" /></button>
        <span className="rm-sr" role="status">{said}</span>
      </div>
    </InDock>
  );
}

const Sign = ({ plus = false }: { plus?: boolean }) => (
  <svg className="i" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round"><path d={plus ? "M12 5v14M5 12h14" : "M5 12h14"} /></svg>
);
