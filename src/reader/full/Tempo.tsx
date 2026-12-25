// How fast words move by themselves, with a step slower and a step faster.
export function Tempo({ wpm, onChange }: { wpm: number; onChange(by: 1 | -1): void }) {
  return (
    <div className="fw-tempo" role="group" aria-label="Speed">
      <button type="button" aria-label="Slower" onClick={() => onChange(-1)}>−</button>
      <span aria-live="polite"><b>{wpm}</b> words a minute</span>
      <button type="button" aria-label="Faster" onClick={() => onChange(1)}>+</button>
    </div>
  );
}
