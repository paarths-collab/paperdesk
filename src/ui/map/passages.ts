// The sentence in an item where an idea comes up. Of a story that isn't finished, only what has been read is looked
// at, so a list never tells what comes later.
import { savedReading } from "../../lib/aiContext";
import type { Idea, mention as Mention } from "../../lib/concepts";
import { getDoc } from "../../lib/repo";
import { hrefFor } from "../router";

export interface Passage { text: string; href: string }

export async function passagesOf(docId: string, idea: Idea, mention: typeof Mention): Promise<Passage[]> {
  const doc = await getDoc(docId);
  if (!doc) return [];
  const reading = savedReading(doc), text = reading.upTo === undefined ? reading.text : reading.text.slice(0, reading.upTo);
  const at = mention(text, [idea.key, ...idea.also.map((a) => a.key)], doc.lang);
  if (!at) return [];
  const said = text.slice(at[0], at[1]).trim();
  return [{ text: said.length > 220 ? `${said.slice(0, 217).trimEnd()}…` : said, href: hrefFor.passage(docId, { offset: at[0], snippet: said }) }];
}
