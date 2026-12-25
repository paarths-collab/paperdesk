import type { Settings } from "../../lib/types";
import { hrefFor } from "../router";
import { Row, Section } from "./parts";

export function ReadingSection(_: { settings: Settings }) {
  return (
    <Section id="reading" title="Reading">
      <Row name="Reading setup" about="A few questions about what makes reading hard, and the ways to read that help with it.">
        <a className="btn" href={hrefFor.setup()}>Set up again</a>
      </Row>
    </Section>
  );
}
