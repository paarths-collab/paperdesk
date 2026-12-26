// A drawing of boxes and arrows (diagram.ts) in the page's colours and the reader's own letters. It can be read as a
// list instead, which is also what people who listen to the page get, and saved as a picture.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "../../ui/icons";
import { arrange, tell, type Drawing, type Told } from "./arrange";
import { layout, type Look, type Plan, type Words } from "./diagram";
import { headOf, pathOf, rectOf, savePicture } from "./picture";
import "./diagram.css";

/** The room and the letters as the page gives them: typeface, size, and the space people set between letters and words. */
function lookAt(el: HTMLElement): Look {
  const css = getComputedStyle(el), letter = parseFloat(css.letterSpacing) || 0, gap = parseFloat(css.wordSpacing) || 0;
  const pen = typeof CanvasRenderingContext2D === "undefined" ? null : document.createElement("canvas").getContext("2d");
  return {
    width: Math.max(220, el.clientWidth || 320), size: parseFloat(css.fontSize) || 15,
    measure(text, size, bold) {
      const spaced = text.length * letter + (text.split(" ").length - 1) * gap;
      if (!pen) return text.length * size * 0.56 + spaced;
      pen.font = `${bold ? 600 : 400} ${size}px ${css.fontFamily}`;
      return pen.measureText(text).width + spaced;
    },
  };
}

/** The look of an element, again when its width changes or its typeface has arrived. */
function useLook() {
  const ref = useRef<HTMLDivElement>(null), [look, setLook] = useState<Look | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let live = true, width = 0;
    const measure = () => { if (live) { width = el.clientWidth; setLook(lookAt(el)); } };
    measure();
    void document.fonts?.load(`600 16px ${getComputedStyle(el).fontFamily}`).then(measure, () => {});
    if (typeof ResizeObserver === "undefined") return () => { live = false; };
    const ro = new ResizeObserver(() => { if (el.clientWidth !== width) measure(); });
    ro.observe(el);
    return () => { live = false; ro.disconnect(); };
  }, []);
  return [ref, look] as const;
}

const Said = ({ words }: { words: Words[] }) => words.map((w, i) => (
  <text key={i} className={`is-${w.tone}`} x={w.x} y={w.y} fontSize={w.size} fontWeight={w.bold ? 600 : 400} textAnchor={w.middle ? "middle" : "start"}>{w.text}</text>
));

function Picture({ plan }: { plan: Plan }) {
  const soft = plan.size * 0.7;
  return (
    <svg aria-hidden="true" width={plan.width} height={plan.height} viewBox={`0 0 ${plan.width} ${plan.height}`}>
      {plan.lines.map((l, i) => (
        <g key={i}>
          <path className="diagram-line" d={pathOf(l.points, soft)} />
          {l.head && <path className="diagram-line" d={headOf(l.points, plan.size)} />}
          {l.plate && <path className="diagram-plate" d={rectOf(l.plate, 4)} />}
          <Said words={l.words} />
        </g>
      ))}
      {plan.boxes.map((b) => <g key={b.id}>{b.look !== "bare" && <path className={`diagram-box is-${b.look}`} d={rectOf(b, soft)} />}<Said words={b.words} /></g>)}
      {plan.marks.map((m, i) => (
        <g key={i} className={m.text ? "diagram-number" : "diagram-dot"}>
          <circle cx={m.x} cy={m.y} r={m.r} />
          {m.text && <text x={m.x} y={m.y + plan.size * 0.29} fontSize={plan.size * 0.84} fontWeight={600} textAnchor="middle">{m.text}</text>}
        </g>
      ))}
    </svg>
  );
}

function List({ told, ordered }: { told: Told[]; ordered?: boolean }) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag>
      {told.map((t, i) => (
        <li key={i}>
          {t.via && <small>{t.via}: </small>}{t.label && <b>{t.label}</b>}
          {t.note && <span>{t.note}</span>}
          {t.more.map((m) => <small key={m}>{m}</small>)}
          {t.under.length > 0 && <List told={t.under} />}
        </li>
      ))}
    </Tag>
  );
}

/** `credit` goes under a saved picture: what it was made from, and by whom. `lang` is the language of the words in it, for screen readers. `children` are more buttons in its row. */
export function Diagram({ drawing, credit, lang, children }: { drawing: Drawing; credit: string; lang?: string; children?: ReactNode }) {
  const [box, look] = useLook(), [asList, setAsList] = useState(false), [said, setSaid] = useState("");
  const found = useMemo(() => arrange(drawing), [drawing]), plan = useMemo(() => look && layout(drawing, look), [drawing, look]);
  if (!found) return null;
  const list = <List told={tell(found)} ordered={found.kind !== "map" && found.kind !== "compare"} />;
  const save = () => {
    if (!box.current || !plan || !look) return;
    savePicture(box.current, plan, look, { title: drawing.title, credit, name: drawing.title || drawing.nodes[0].label }).then((ok) => setSaid(ok ? "Saved with your downloads." : "This browser can’t make a picture."), () => setSaid("The picture couldn’t be saved. Try again."));
  };
  return (
    <figure className="diagram">
      {drawing.title && <h3 lang={lang}>{drawing.title}</h3>}
      <div ref={box} className="diagram-view" lang={lang}>
        {asList ? <div className="diagram-list">{list}</div> : <>{plan && <Picture plan={plan} />}<div className="diagram-heard">{list}</div></>}
      </div>
      {drawing.says && <figcaption lang={lang}>{drawing.says}</figcaption>}
      <div className="diagram-acts">
        <button type="button" onClick={() => setAsList(!asList)}><Icon name={asList ? "map" : "list-bullet"} />{asList ? "Show the drawing" : "Read as a list"}</button>
        {!asList && <button type="button" onClick={save}><Icon name="download" />Save picture</button>}
        {children}
        <span role="status">{said}</span>
      </div>
    </figure>
  );
}
