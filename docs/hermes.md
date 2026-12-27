# A private Hermes reading coach

Paperdesk can ask [Nous Research’s Hermes Agent](https://github.com/NousResearch/hermes-agent) for a suggestion about selected text or a set of study prompts as you read. You review the quote, reason and proposed wording before saving anything. The coach is off by default and uses a separate server connection from Paperdesk’s other AI features.

**Use a dedicated gateway for one reader.** A document can contain instructions intended to mislead an agent. Standard Hermes installations can have tools that execute commands, read files or contact other services. Paperdesk sends no tools and requests a text response, but only the gateway controls what its agent can actually do. Give it a clean profile, no plugins or MCP servers, and no access to private files, credentials or other profiles. Use a separate low-privilege account or container for isolation. Keep the API on loopback.

## 1. Prepare a local gateway

This example uses Linux, Git, [uv](https://docs.astral.sh/uv/), Python 3 for the verification command and an OpenAI-compatible **local model server**. Start the model server separately. It needs a real context window of at least 64,000 tokens for this Hermes revision. Find its model ID and base URL in the model server’s settings.

Use a fresh directory. These commands pin the tested Hermes revision and install its locked dependencies in a separate virtual environment. Stop if the directory already exists.

```bash
set -eu
umask 077
export COACH="$HOME/paperdesk-coach"
mkdir "$COACH"
mkdir "$COACH/home" "$COACH/profile" "$COACH/runtime" "$COACH/work"
git clone --filter=blob:none --no-checkout https://github.com/NousResearch/hermes-agent.git "$COACH/source"
git -C "$COACH/source" checkout --detach 5baeca640873f2d0482339f424b857d19cf5423e
export UV_PROJECT_ENVIRONMENT="$COACH/venv"
(cd "$COACH/source" && uv sync --frozen --no-dev --no-install-project --python 3.14)
```

Set the following three values to match the model you serve. The test used a deterministic local substitute at port 18081. Replace its example ID before using a real model. The example assumes a local endpoint requiring no provider key.

```bash
MODEL_ID='test-local-model'
MODEL_URL='http://127.0.0.1:18081/v1'
MODEL_CONTEXT=131072

cat > "$COACH/profile/config.yaml" <<YAML
_config_version: 61
model:
  provider: custom
  default: "$MODEL_ID"
  base_url: "$MODEL_URL"
  api_mode: chat_completions
  context_length: $MODEL_CONTEXT
platform_toolsets:
  api_server: []
gateway:
  multiplex_profiles: false
  platforms:
    api_server:
      skip_context_files: true
memory:
  memory_enabled: false
  user_profile_enabled: false
  provider: ""
auxiliary:
  title_generation:
    enabled: false
  background_review:
    enabled: false
skills:
  project_discovery: false
curator:
  enabled: false
security:
  allow_lazy_installs: false
logging:
  level: WARNING
terminal:
  cwd: "$COACH/work"
YAML

printf '%s\n' 'You are a reading coach. Return only the requested JSON object.' > "$COACH/profile/SOUL.md"
cat > "$COACH/profile/.env" <<ENV
API_SERVER_ENABLED=true
API_SERVER_PORT=18642
API_SERVER_HOST=127.0.0.1
API_SERVER_KEY=$(python3 -c 'import secrets; print(secrets.token_hex(32))')
API_SERVER_MODEL_NAME=hermes-agent
OPENAI_BASE_URL=$MODEL_URL
OPENAI_API_KEY=local-placeholder
ENV
```

Keep `api_server: []` explicit. Omitting it can restore default tools. This profile disables built-in memories, project context, automatic reviews and the extra call for a session title. Hermes still adds its identity and runtime metadata, including paths. Keep its `SOUL.md` generic. If your model requires authentication, replace the placeholder in the **Hermes profile** with the credential for that model endpoint only.

Run the gateway in the foreground. The empty environment prevents it from inheriting credentials from your normal shell. For later starts, set `COACH="$HOME/paperdesk-coach"` again.

```bash
cd "$COACH/work"
env -i HOME="$COACH/home" HERMES_HOME="$COACH/profile" \
  HERMES_RUNTIME_DIR="$COACH/runtime" HERMES_IGNORE_RULES=1 \
  PATH="$COACH/venv/bin:/usr/bin:/bin" PYTHONPATH="$COACH/source" \
  python -u -m gateway.run
```

## 2. Verify isolation and connect Paperdesk

In another terminal, from the Paperdesk repository, check the actual API toolsets before sending any reading material. Repeat after upgrading Hermes or changing its configuration. If the check fails, leave the coach off until you have verified the gateway configuration.

```bash
set -eu
COACH="$HOME/paperdesk-coach"
export HERMES_BASE_URL=http://127.0.0.1:18642/v1
export HERMES_API_KEY="$(sed -n 's/^API_SERVER_KEY=//p' "$COACH/profile/.env")"
export HERMES_MODEL=hermes-agent
python3 - <<'PY'
import json, os, urllib.request
request = urllib.request.Request(os.environ["HERMES_BASE_URL"] + "/toolsets",
    headers={"Authorization": "Bearer " + os.environ["HERMES_API_KEY"]})
with urllib.request.urlopen(request, timeout=15) as res:
    listing = json.load(res)
tools = listing["data"]
if (listing["platform"] != "api_server" or listing["object"] != "list"
        or not tools or any(t.get("enabled") is not False for t in tools)):
    raise SystemExit("Stop and review the gateway toolsets.")
print("No API toolsets enabled.")
PY
npm run dev
```

For a lasting setup, put the same three `HERMES_*` values in Paperdesk’s private `.env.local` or backend secret store and restart the server. The key must match Hermes’s `API_SERVER_KEY`. Keep all keys out of the browser, source control, frontend builds and `VITE_*` variables. If the backend runs on a different machine, use a private authenticated HTTPS connection reachable from that machine. A hosted server’s loopback points to itself.

## 3. Try one passage

1. Enable **Use AI** in **Settings → AI and privacy**. In **Settings → Reading → Learning → Hermes reading coach**, turn on **Use Hermes**. The configuration check only verifies that Paperdesk has the required server settings.
2. Select a short passage, open **⋯ → Hermes**, and review what will be sent. Try a focus such as “Protect my writing time.” You can leave your goal, profile and ratings out with **Include personal details**. With **My selection**, these are excluded by default. Choose **Action** and press **Ask Hermes**.
3. Check the quote and edit the suggestion. Save it for today or tomorrow, skip it, or ask for something shorter. With **My selection** privacy, section invitations stay off.

Before **each** submission, Paperdesk makes an authenticated GET to Hermes’s `/v1/toolsets` with no reader content. A 10-second timeout, rejected key, redirect, missing or malformed list, or any toolset without an explicit `enabled: false` stops the request before the passage leaves Paperdesk or a Quick request is counted. This check relies on the gateway reporting its capabilities honestly. It cannot detect hidden plugins or enforce process isolation.

After the check, Paperdesk charges one Quick AI request and waits up to 60 seconds for the completion. It rejects malformed answers, incomplete completions and suggestions without an exact supporting quote. A matching quote alone cannot establish that the advice is accurate. If there is no useful suggestion, try a different passage or focus.

## 4. Choose how Hermes learns

In **Learning settings** or **Reading guide → Coach → Personalize Hermes**, turn on **Learn from study history**. You can use this without enrolling a book in automatic coaching. Paperdesk looks at up to 90 days of study activity on this device. It uses the original records, excluding deleted items, items kept away from AI and items still awaiting a privacy check.

For example, if you missed two of your last five reviews, the guide can suggest a recall check. When actions pile up, it can suggest a smaller step. Strong recall can prompt a harder exercise. The daily plan uses your typical study time when enough sessions exist. You can see the evidence, adjust the difficulty and override the preferred format. This personalization uses local rules and feedback. It does not retrain the model.

**Share study patterns** is a separate opt-in. Personal requests can then include a changing summary of counts and advice, and a format preference inferred from your history. Check the preview before allowing coaching. The summary can use results from this item or, when evidence is sparse, from other eligible items. It excludes other books’ text, titles, questions, answers, task names and journal entries. Your current passage, goal and profile travel separately with personal coaching requests.

## 5. Try coaching while reading

Open **Reading guide → Coach**. On laptops it sits beside the text. Read **What’s shared with the text** and choose a request limit of 3, 6, 12 or 24. The default is three attempts during this visit. For automatic help on later visits, switch on **Remember for this item** before pressing **Allow automatic coaching for this item**. This records permission in the current browser for this saved item only. Its daily count resets at 4 am local time. Your server’s Quick limit still applies.

- Opening the book or granting permission alone sends no text. After you spend at least 20 seconds reading a section of 120 words or more and reach the end, Paperdesk can send up to the last 4,000 characters from the part you read. In long chapters it can also pause at a completed paragraph after at least four minutes of sustained reading and 300 words. Automatic offers are at least four minutes apart. Skipping ahead, focus mode or another open sheet can suppress them.
- **Coach this paragraph** requests help immediately for the current selection or paragraph, up to 4,000 characters. Both paths include your goal, profile, format preference, rating summary and any approved study patterns. Both count toward your limit, including failed attempts.
- Check the quote, challenge the argument and try the exercise. Review each proposed flashcard and action before saving. Unsaved drafts expire when you leave the reader. Closing the guide alone keeps coaching active.
- **Stop coaching** stops future automatic requests and tells Paperdesk to stop waiting. You can also revoke a remembered permission in **Learning settings → Automatic coaching**, including from another tab. A gateway or model provider may continue processing an already sent request, charge for it or retain it.
- Changing the book text or goal invalidates its permission. Changing the learning profile or sharing setting ends automatic permissions across items. **My selection**, **Keep away from AI** and disabling AI block automatic coaching. Local section invitations never grant permission to send text.

The Focus, Plan and Report tabs, reading paths, connections, outcomes and Home’s daily plan can all work locally without a running Hermes gateway. Passage ranking uses word matches and a small vocabulary of related terms. Reports use per-item evidence because past study cannot reliably be assigned to individual chapters. They show changes in recorded results without attributing those changes to a book.

## Data and retention

The one-off request sends the previewed passage, preferred format and any focus you enter. When included, your reading goal, profile, summary of your ratings and any approved study patterns travel with the request. A separate switch lets you include the counts of missed flashcard reviews and actions tried for this item. Section invitations remain local.

With **Adapt to me**, recent skips, ratings and requests for shorter answers influence the next suggestion. Paperdesk keeps the last 12 ratings on this device. After you complete an action, Home asks whether it helped. You can also rate a flashcard when you save it. **Learn from study history** additionally keeps helpfulness totals by format across visits. Once both formats have at least three ratings, a clear difference can affect which draft comes first. Switching learning off clears these totals and disables pattern sharing.

**Start learning from today** clears ratings and difficulty and ignores earlier activity. **Forget Hermes** removes local coaching permissions, settings, ratings and pending follow-ups. Saved flashcards, actions and study records stay in your library. If you enable learning again, it can use existing activity again.

Paperdesk starts a fresh request without forwarding session headers. **Hermes can still retain the request and response in its own session database.** This was observed in `$HERMES_HOME/state.db` even with memory disabled. Logs and backups may contain sensitive material. Default INFO logging can include passage previews. A model provider can also retain data under its own policy. Manage and delete those copies separately. Only submit material you are comfortable sharing with every service in that chain.

## Verification scope

Both the single suggestion and the coaching response were exercised through the pinned Hermes gateway on loopback with a deterministic local model substitute. Two identical requests produced distinct conversations, one model completion per request and zero tools in the model payload. Test markers in project instructions and user memory files stayed out of the model input. A separate loopback smoke test used synthetic passages and Qwen3-0.6B via llama.cpp. Both coaching briefs and one of three single suggestions passed validation. The two rejected suggestions passed on a second run with a JSON schema enforced by the local model server. One answer still ignored a time preference. These short examples cannot predict accuracy on your own books. Hosted model networking and provider retention were not tested.

Run `npm test -- worker/hermes.test.ts` to check the Paperdesk route against a local simulated gateway.
