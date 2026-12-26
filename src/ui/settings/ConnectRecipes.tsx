// Short recipes, each with what it needs. The long ones are in docs/connect.md.
import type { ReactNode } from "react";
import { readInButton } from "../capture-logic";
import { CopyLine } from "./CopyLine";

const Recipe = ({ name, needs, children }: { name: string; needs: string; children: ReactNode }) => (
  <details className="con-part"><summary><b>{name}</b> <span className="muted">{needs}</span></summary><div className="con-body">{children}</div></details>
);

export function Recipes() {
  const here = location.origin;
  return (
    <>
      <h3>Recipes</h3>
      <Recipe name="Apple Shortcuts" needs="Nothing to pay">
        <ol className="steps">
          <li>In Shortcuts, make a shortcut named <b>Save to Paperdesk</b> and turn on <b>Show in Share Sheet</b>.</li>
          <li>Add <b>Get Contents of URL</b>. Address:<CopyLine text={`${here}/api/in`} what="Address" /></li>
          <li>Method <b>POST</b>. Add a header <b>Authorization</b> with <b>Bearer</b>, a space and your key.</li>
          <li>Request body <b>JSON</b>, one field <b>url</b> set to <b>Shortcut Input</b>.</li>
        </ol>
      </Recipe>
      <Recipe name="n8n" needs="Free if you run it yourself">
        <p>To send in: an <b>HTTP Request</b> node, POST to <code>/api/in</code> with the key. To get out: a <b>Webhook</b> node as the address for messages, or an <b>RSS Feed Trigger</b> with the feed.</p>
      </Recipe>
      <Recipe name="Zapier" needs="Feed: free plan. Webhooks: paid plan">
        <p>Free: <b>RSS by Zapier</b> with your feed address. Paid: <b>Webhooks by Zapier</b>, Catch Hook, as the address for messages.</p>
      </Recipe>
      <Recipe name="Notion" needs="Through Zapier or n8n">
        <p>Start from your feed or a message in Zapier or n8n, and add a Notion step that makes a page or a row.</p>
      </Recipe>
      <Recipe name="Your own tools" needs="Nothing to pay">
        <CopyLine text={`curl ${here}/api/in -H "Authorization: Bearer YOUR_KEY" -d "url=https://example.com/article"`} what="Command" />
      </Recipe>
      <Recipe name="“Read in Paperdesk” button" needs="Nothing to set up">
        <p>For your own site, newsletter or shop. Paste it into the page. It asks each reader once where their Paperdesk is.</p>
        <CopyLine text={readInButton()} what="Button" />
      </Recipe>
      <Recipe name="Without any of this" needs="Nothing to set up">
        <p>A link to <code>{here}/#/add?url=…</code> puts a page in front of you to save. For words: <code>#/capture?from=share&amp;title=…&amp;text=…</code></p>
      </Recipe>
    </>
  );
}
