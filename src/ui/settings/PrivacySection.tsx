// What leaves this device: what is sent to the AI and when, and what never is.
import type { Settings } from "../../lib/types";
import type { Share } from "../../lib/aiContext";
import { saveSettings } from "../common";
import { Choice, Row, Section } from "./parts";

const ABOUT: Record<Share, string> = {
  all: "Questions about an article send the article, up to about 9,000 words. For a book, that is the part around where you are.",
  part: "Questions send about two pages around the place you’re reading, never the whole text.",
  passage: "Only words you select yourself are sent. Summaries and questions about a whole chapter won’t work.",
};

export function PrivacySection({ settings }: { settings: Settings }) {
  const { ai } = settings;
  return (
    <Section id="privacy" title="Privacy" lead="Your library, highlights, notes and reading history are kept on this device (and on your own server, if you turned Sync on). Nothing is sent to an AI until you ask for something that needs it.">
      <Row col name="What the AI may see" about={ABOUT[ai.share]}>
        <Choice<Share> name="What the AI may see" value={ai.share} options={[["passage", "My selection"], ["part", "This part"], ["all", "The article"]]} onPick={(share) => saveSettings({ ai: { ...ai, share } })} />
      </Row>
      <Row col name="Good to know" about={<>
        Reading modes, listening with your device’s voices, highlights, notes, flashcards and search all work without AI and without a connection.
        Requests go through Paperdesk’s own server to OpenAI, which is asked not to store them. {ai.enabled ? "To send nothing at all, turn AI off above." : "AI is off now, so nothing is sent."}
      </>} />
    </Section>
  );
}
