// What leaves this device: what is sent to the AI and when, and what never is.
import type { Doc, Settings } from "../../lib/types";
import type { Share } from "../../lib/aiContext";
import { useService } from "../../lib/service";
import { saveSettings } from "../common";
import { listDocs, updateDoc, useLive } from "../deps";
import { hrefFor } from "../router";
import { toast } from "../toast";
import { Choice, Row, Section, Switch } from "./parts";

const ABOUT: Record<Share, string> = {
  all: "Questions about an article send the article, up to about 9,000 words. For a book, that is the part around where you are.",
  part: "Questions send about two pages around the place you’re reading. A short text is sent whole.",
  passage: "Only words you select yourself are sent, with the heading or title above them. Summaries and questions about a whole chapter won’t work.",
};

export function PrivacySection({ settings }: { settings: Settings }) {
  const { ai } = settings, to = useService(), away = useLive(() => listDocs().then((all) => all.filter((d) => d.noAi)).catch(() => []), [], [] as Doc[]);
  const set = (patch: Partial<Settings["ai"]>) => saveSettings({ ai: { ...ai, ...patch } });
  const canSort = ai.enabled && ai.share !== "passage", when = !ai.enabled ? "AI is off, so nothing is sent to one."
    : canSort && ai.sort ? "AI runs when you ask for help and when you add an article, to sort it." : "Nothing is sent to an AI until you ask for help or allow automatic coaching.";
  return (
    <Section id="privacy" title="Privacy" lead={`Your library, highlights, notes and reading history are kept on this device (and on your own server, if you turned Sync on). ${when}`}>
      <Row col name="What the AI may see" about={ABOUT[ai.share]}>
        <Choice<Share> name="What the AI may see" value={ai.share} options={[["passage", "My selection"], ["part", "This part"], ["all", "The article"]]} onPick={(share) => set({ share })} />
      </Row>
      {canSort && (
        <Row name="Sort new articles with AI" about={`Sends ${ai.share === "part" ? "the first two pages" : "the text"} of the web pages you add, for a genre, tags and a short summary. Your own files are only sent when you ask. When it is off, simple rules on this device do the sorting, and you can ask the AI for a single item.`}>
          <Switch name="Sort new articles with AI" on={ai.sort} onChange={(sort) => set({ sort })} />
        </Row>
      )}
      <Row col name="Kept away from AI" about={away.length ? "Nothing of these is ever sent: not the text, not your highlights, not the notepad."
        : "You can keep single items away from AI, whatever is chosen above: open an item’s page, choose Edit, and switch on “Keep away from AI”."}>
        {away.length > 0 && (
          <ul className="set-list">
            {away.map((d) => (
              <li key={d.id}>
                <a href={hrefFor.item(d.id)}>{d.title || "Untitled"}</a>
                <button className="btn sm" type="button" aria-label={`Let AI help again: ${d.title || "Untitled"}`}
                  onClick={() => updateDoc(d.id, { noAi: undefined }).then(() => toast("AI can help with it again"), () => toast("Couldn’t save that. Try again.", true))}>Let AI help again</button>
              </li>
            ))}
          </ul>
        )}
      </Row>
      <Row col name="Good to know" about={<>
        Reading modes, listening with your device’s voices, highlights, notes, flashcards and search all work without AI and without a connection.
        General AI requests go through Paperdesk’s own server to {to.name}{to.openAi ? ", which is asked not to store them" : ""}. The optional <a href={hrefFor.settings("learning")}>Hermes reading coach</a> uses a separate gateway and model provider that may retain your requests. If you allow automatic coaching in the reading guide, it can send passages and personal details during this visit or future visits to that item, including a study summary if you allow it. Revoke item permissions in Learning settings. My selection disables automatic coaching and leaves your goal, profile and ratings out by default. {ai.enabled ? "To send nothing at all, turn AI off above." : ""}
      </>} />
    </Section>
  );
}
