// Asking a service other than OpenAI (aiService.ts): either form of request, only what such a service knows, and a
// check of its own on answers that have to have a shape, because not every service can hold a model to one.
import { DATA_TASKS, type DataTask } from "../src/lib/aiTasks";
import { readShape } from "../src/lib/shape";
import { chatAdapter, connect, eventStream, formatOf, instructionsOf, messagesOf, readAnswer, relay, responsesAdapter, type AiInput, type Asked, type Via } from "./ai";
import { AiHttpError } from "./aiErrors";
import type { Form, OtherService } from "./aiService";
import type { Plan } from "./models";

/** A model on someone's own computer may take its time, above all the first time. */
const TIMEOUT_MS = 300_000;

/** A refusal, with the status the service gave, to tell whether asking another way could help. */
export class Refused extends AiHttpError {
  constructor(public upstream: number, error: AiHttpError) { super(error.code, error.message, error.status); }
}

export function serviceError(name: string, model: string, status: number, type = "", code = ""): AiHttpError {
  if (status === 401 || status === 403) return new AiHttpError("not-set-up", `${name} refused Paperdesk’s key. Whoever set Paperdesk up can check AI_API_KEY. Everything else works.`);
  if (status === 404) return new AiHttpError("server", `${name} didn’t find the model “${model}”. Whoever set Paperdesk up can check that it is there.`);
  if (status === 429) return new AiHttpError("server", `${name} says to slow down (too many requests). Wait a minute and try again.`);
  if (status === 413 || /context_length|too_long|too large/i.test(`${type} ${code}`)) return new AiHttpError("too-long", `That’s too much text for ${name} in one go. Try a shorter selection.`);
  if (status >= 500) return new AiHttpError("server", `${name} is having problems right now. Try again in a few minutes.`);
  return new AiHttpError("server", `${name} couldn’t handle that request (error ${status}). Try again, or try a shorter question.`);
}

export function viaOf(service: OtherService, form: Form, model: string): Via {
  return {
    url: `${service.base}/${form === "chat" ? "chat/completions" : "responses"}`,
    headers: service.key ? { Authorization: `Bearer ${service.key}` } : {},
    name: service.name,
    adapter: form === "chat" ? chatAdapter : responsesAdapter,
    refusal: (status, type, code) => new Refused(status, serviceError(service.name, model, status, type, code)),
    timeoutMs: TIMEOUT_MS,
  };
}

type Message = { role: "user" | "assistant"; content: string };
type Format = NonNullable<ReturnType<typeof formatOf>>;

/** Only what every such service knows: no storing, caching, thinking effort or web search. With a shape that the
 *  service can't be given (`inWords`), the shape is asked for in the instructions. */
export function otherBody(form: Form, model: string, plan: Plan, messages: Message[], format: Format | null, inWords: boolean): Record<string, unknown> {
  let instructions = instructionsOf(plan.task);
  if (format && inWords) instructions += `\n\nReply with only one JSON object that matches this JSON schema, and nothing before or after it:\n${JSON.stringify(format.schema)}`;
  const shaped = format && !inWords ? format : null;
  if (form === "responses") {
    return { model, instructions, input: messages, stream: true, max_output_tokens: plan.maxOutputTokens, ...(shaped ? { text: { format: shaped } } : {}) };
  }
  return {
    model, messages: [{ role: "system", content: instructions }, ...messages], stream: true, max_tokens: plan.maxOutputTokens,
    ...(shaped ? { response_format: { type: "json_schema", json_schema: { name: shaped.name, strict: true, schema: shaped.schema } } } : {}),
  };
}

// What was found out about a service, until the server starts again.
const forms = new Map<string, Form>();
const noShapes = new Set<string>();
export function forgetServices(): void { forms.clear(); noShapes.clear(); }

/** Sends it in the form the service takes, and without the shape when the service won't have one. */
async function ask(service: OtherService, model: string, plan: Plan, messages: Message[], signal: AbortSignal): Promise<{ asked: Asked; via: Via }> {
  const format = formatOf(plan.task), known = service.form ?? forms.get(service.base), tries: Form[] = known ? [known] : ["chat", "responses"];
  let first: unknown;
  for (const form of tries) {
    const via = viaOf(service, form, model), shapes = `${service.base} ${form} ${model}`;
    const send = (inWords: boolean) => connect(via, otherBody(form, model, plan, messages, format, inWords), signal);
    try {
      let asked: Asked;
      try {
        asked = await send(noShapes.has(shapes));
      } catch (e) {
        if (!format || noShapes.has(shapes) || !(e instanceof Refused) || (e.upstream !== 400 && e.upstream !== 422) || e.code === "too-long") throw e;
        asked = await send(true);
        noShapes.add(shapes);
      }
      forms.set(service.base, form);
      return { asked, via };
    } catch (e) {
      first ??= e;
      if (!(e instanceof Refused) || (e.upstream !== 404 && e.upstream !== 405)) throw e;
    }
  }
  throw first;
}

/** Some models think aloud first, between <think> marks: that isn't part of the answer. */
export function withoutThinking(out: (text: string) => void): (piece: string) => void {
  const OPEN = "<think>", CLOSE = "</think>";
  let state: "start" | "thinking" | "answer" = "start", held = "";
  return (piece) => {
    if (state === "answer") return out(piece);
    held += piece;
    if (state === "start") {
      const at = held.trimStart();
      if (OPEN.startsWith(at.slice(0, OPEN.length)) && at.length < OPEN.length) return;
      if (!at.startsWith(OPEN)) { state = "answer"; out(held); return; }
      state = "thinking";
    }
    const end = held.indexOf(CLOSE);
    if (end < 0) return;
    state = "answer";
    const rest = held.slice(end + CLOSE.length).trimStart();
    if (rest) out(rest);
  };
}

/** The JSON in an answer (perhaps fenced, or with words around it), when it has the shape the task needs. */
export function readJsonAnswer(task: Plan["task"], text: string): string | null {
  const from = text.indexOf("{"), to = text.lastIndexOf("}");
  if (from < 0 || to < from) return null;
  let value: unknown;
  try { value = JSON.parse(text.slice(from, to + 1)); } catch { return null; }
  const fits = task === "classify"
    ? typeof (value as { genre?: unknown }).genre === "string"
    : readShape(DATA_TASKS[task as DataTask], value) !== undefined;
  return fits ? JSON.stringify(value) : null;
}

const AGAIN = "That reply couldn’t be read. Answer again with only the JSON object that matches the schema, and nothing else.";

async function gather(asked: Asked, via: Via): Promise<{ text: string; incomplete: boolean; refused: boolean; failed: boolean }> {
  const out = { text: "", incomplete: false, refused: false, failed: false };
  const take = withoutThinking((t) => { out.text += t; });
  const finished = await readAnswer(asked, via.adapter(), {
    text: take, refused: () => { out.refused = true; }, source: () => {},
    done: (end) => { out.incomplete = !!end.incomplete; }, failed: () => { out.failed = true; },
  });
  if (!finished) out.incomplete = true;
  return out;
}

/** The request is on its way to a service other than OpenAI; the answer comes to the app as it does from OpenAI. */
export async function askOther(service: OtherService, plan: Plan, input: AiInput, clientSignal?: AbortSignal): Promise<Response> {
  const model = plan.usage === "deeper" ? service.deeper : service.quick;
  const name = input.trimmed ? `${model}, which saw only part of the text` : model;
  const stop = new AbortController(), signal = clientSignal ? AbortSignal.any([stop.signal, clientSignal]) : stop.signal;
  const messages = messagesOf(input);
  let { asked, via } = await ask(service, model, plan, messages, signal);

  if (!formatOf(plan.task)) {
    // Thinking aloud is taken out as the words stream past.
    const inner = via.adapter;
    return relay(asked, { ...via, adapter: () => {
      const adapter = inner();
      let take: ((t: string) => void) | undefined;
      return {
        event: (data, sink) => { take ??= withoutThinking(sink.text); adapter.event(data, { ...sink, text: take }); },
        whole: (json, sink) => adapter.whole(json, { ...sink, text: withoutThinking(sink.text) }),
      };
    } }, name);
  }

  return eventStream(async (send) => {
    try {
      for (let attempt = 1; ; attempt++) {
        const out = await gather(asked, via);
        if (out.refused) return send({ error: "The AI didn’t want to answer this. Try other words.", code: "server" });
        const json = out.failed ? null : readJsonAnswer(plan.task, out.text);
        if (json) {
          send({ t: json });
          return send({ done: true, sources: [], model: name, ...(out.incomplete ? { incomplete: true } : {}) });
        }
        if (attempt > 1) return send({ error: `${service.name} sent an answer Paperdesk couldn’t read. Try again, or use a larger model.`, code: "server" });
        ({ asked, via } = await ask(service, model, plan, [...messages, { role: "assistant", content: out.text.slice(0, 4000) || "(nothing)" }, { role: "user", content: AGAIN }], signal));
      }
    } catch (e) {
      send(e instanceof AiHttpError ? { error: e.message, code: e.code }
        : { error: signal.aborted ? `${service.name} took too long to answer. Try again.` : `The connection to ${service.name} dropped. Try again.`, code: "network" });
    }
  }, () => { stop.abort(); });
}
