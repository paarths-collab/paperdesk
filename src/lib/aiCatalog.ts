// Standard USD rates per million tokens (voice duration rates are per minute).
// https://developers.openai.com/api/docs/pricing
export const textModels = [
  { id: "gpt-6-luna", name: "GPT-6 Luna", input: 0.10, cached: 0.01, output: 0.50, allowNone: true },
  { id: "gpt-6.1-terra", name: "GPT-6.1 Terra", input: 1, cached: 0.05, output: 5, allowNone: true },
  { id: "gpt-6.2-sol", name: "GPT-6.2 Sol", input: 2, cached: 0.10, output: 10, allowNone: false },
  { id: "gpt-6.3-astra", name: "GPT-6.3 Astra", input: 8, cached: 0.40, output: 40, allowNone: false },
] as const;

export const voiceModels = [
  { id: "gpt-transcribe", name: "GPT-Transcribe", minute: 0.0045 },
  { id: "gpt-4o-mini-transcribe", name: "GPT-4o Mini Transcribe", audio: 3, input: 1.25, output: 5 },
  { id: "gpt-4o-transcribe", name: "GPT-4o Transcribe", audio: 6, input: 2.50, output: 10 },
  { id: "whisper-1", name: "Whisper", minute: 0.006 },
] as const;

export const textRoles = ["quick", "deeper", "web", "classify"] as const;
export type AiPreferences = Record<typeof textRoles[number], typeof textModels[number]["id"]> & {
  voice: "default" | typeof voiceModels[number]["id"];
  budgetCents: number | null;
};
export const defaultPreferences: AiPreferences = {
  quick: textModels[0].id, deeper: textModels[1].id, web: textModels[0].id,
  classify: textModels[0].id, voice: "default", budgetCents: null,
};
export type ModelSpend = { model: string; calls: number; unpriced: number; nanos: number };
export type CreditEstimate = { updated: string; nanos: number; unpriced: number };
export const limitKinds = ["quick", "deeper", "web", "voice"] as const;
export type LimitKind = typeof limitKinds[number];
export type DailyLimits = Record<LimitKind, number>;
export const maxDailyLimits: DailyLimits = { quick: 10_000, deeper: 10_000, web: 10_000, voice: 1_000 };

export type AiOverview = {
  limits: DailyLimits;
  credit: CreditEstimate | null;
  preferences: AiPreferences;
  configured: boolean;
  defaultVoice: string;
  month: string;
  spend: ModelSpend[];
  /** Who answers, when the server is set up for another service than OpenAI (left out: OpenAI). */
  service?: { name: string; openAi: boolean; webSearch: boolean; priced: boolean };
  /** The server can make speech with the paid voice. */
  speech?: boolean;
};
