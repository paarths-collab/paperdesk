// The two colour pickers, shared by Settings and the reading views: page colours shown as small pages,
// and highlighters shown as real highlighted words. Styles: the end of palette.css.
import type { CSSProperties } from "react";
import { HL_COLORS, MAX_COLORS, toggleColor, validColors } from "../lib/palette";
import type { Tone } from "../reader/appearance";

/** One small page per page colour: its paper, its ink and a marked line. */
export function ToneCards({ tones, value, label, onPick }: { tones: Tone[]; value: string; label: string; onPick(id: string): void }) {
  return (
    <div className="tone-cards" role="group" aria-label={label}>
      {tones.map(([id, bg, ink, name]) => (
        <button key={id} type="button" className="tone-card" data-tone={id} aria-pressed={value === id} onClick={() => onPick(id)}>
          <span className="tone-page" style={{ background: bg, color: ink, "--mark": `var(--tone-mark-${id})` } as CSSProperties} aria-hidden="true">
            <b>Aa</b><i /><i className="is-marked" /><i />
          </span>
          <span className="tone-name">{name}</span>
        </button>
      ))}
    </div>
  );
}

/** All ten highlighters as marked words; tap to add or remove from the menu (1 to 5, in the order picked). */
export function HighlightPicker({ colors, onColors, toast }: { colors: string[] | undefined; onColors(colors: string[]): void; toast(message: string): void }) {
  const chosen = validColors(colors);
  return (
    <div className="hl-picker">
      <div className="hl-picks">
        {HL_COLORS.map(({ id, name }) => {
          const at = chosen.indexOf(id);
          return (
            <button key={id} type="button" className="pick" aria-pressed={at >= 0} aria-label={at < 0 ? name : `${name}, ${at + 1}`}
              style={{ "--hl": `var(--hl-${id})`, "--sw": `var(--sw-${id})` } as CSSProperties}
              onClick={() => {
                const r = toggleColor(chosen, id);
                if (r.error !== undefined) toast(r.error);
                else onColors(r.colors);
              }}>
              <span>{name}</span>
              {at >= 0 && <b>{at + 1}</b>}
            </button>
          );
        })}
      </div>
      <p className="hl-picks-note">{chosen.length} of {MAX_COLORS} in your menu, in this order. Tap to add or remove.</p>
    </div>
  );
}
