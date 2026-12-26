// The paragraphs near the window, followed as the page moves: what the spotlight dims and where words get bold
// beginnings. Half a screen either way is ready, and it is looked up again after an eighth of a screen. (Browsers draw
// all marked text again whenever something on the page changes, so what is out of sight must not be marked.)
import { useLayoutEffect, useRef, useState } from "react";
import type { Place } from "../../lib/search";
import { useKitEvent, useReader } from "../reader";
import { unitsOf, type Block, type Units } from "../units";
import { blocksNear, stretch } from "./near";

export interface Near { blocks: Block[]; /** Their text, with what lies between them. */ place: Place }

export function useNear(on: boolean): Near | null {
  const { api } = useReader();
  const [near, setNear] = useState<Near | null>(null), seen = useRef<{ y: number; units?: Units; ends?: string }>({ y: 0 });
  const look = () => {
    if (!api || !on) return;
    const units = unitsOf(api), { blocks } = units, h = window.innerHeight, was = seen.current;
    const ends = blocksNear(blocks, units.blockAt(api.position().offset)?.index ?? 0, (b) => b.el.getBoundingClientRect(), -h / 2, h * 1.5);
    seen.current = { y: window.scrollY, units, ends: String(ends) };
    if (was.units !== units || was.ends !== String(ends)) setNear(ends && { blocks: blocks.slice(ends[0], ends[1] + 1), place: stretch(blocks, ends, api.text().length) });
  };
  useLayoutEffect(look, [api, on]); // eslint-disable-line react-hooks/exhaustive-deps
  useKitEvent("move", () => { if (Math.abs(window.scrollY - seen.current.y) > window.innerHeight / 8) look(); });
  useKitEvent("layout", look);
  return near;
}
