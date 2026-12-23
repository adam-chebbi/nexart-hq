// The AI providers Nexart HQ can connect to. Nexart HQ installs no AI engine:
// it talks to the provider the user chooses, with the user's own key.
//
// "Free" claims follow one rule: a model gets the Free badge only when the
// provider's own live model list says it costs $0 (OpenRouter publishes
// prices per model). Providers with a free tier whose limits change get a
// "Free tier" label on the provider instead, never on invented model lists.
// Keep the ids in sync with `src-tauri/src/ai.rs`.

export type ProviderId = "anthropic" | "openai" | "gemini" | "openrouter" | "omniroute" | "groq" | "deepseek" | "mistral" | "custom";

export type CostLabel =
  /** Some models are $0, marked per model from the provider's live prices. */
  | "free-models"
  /** The provider has a free tier with limits it sets and changes. */
  | "free-tier"
  /** A router the user runs themselves; free if they connect free providers. */
  | "self-hosted"
  | "paid";

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  /** One plain sentence for founders. */
  blurb: string;
  cost: CostLabel;
  /** Where the user gets a key. */
  keyUrl: string | null;
  keyHint: string;
  /** The user may change the address (self-hosted or custom). */
  editableUrl: boolean;
  defaultUrl: string;
  /** A verified default model id, or "" to pick from the provider's live list. */
  suggestedModel: string;
  note?: string;
}

export const PROVIDERS: ProviderInfo[] = [
  {
    id: "openrouter",
    name: "OpenRouter",
    blurb: "One key for hundreds of models, including free ones.",
    cost: "free-models",
    keyUrl: "https://openrouter.ai/settings/keys",
    keyHint: "Starts with sk-or-",
    editableUrl: false,
    defaultUrl: "https://openrouter.ai/api/v1",
    suggestedModel: "openrouter/free",
    note: "Free models are limited by OpenRouter: 20 requests a minute and 50 a day (1,000 a day after buying $10 of credits). The list of free models changes often.",
  },
  {
    id: "gemini",
    name: "Google Gemini",
    blurb: "Google's models. A free tier is available with a Google account.",
    cost: "free-tier",
    keyUrl: "https://aistudio.google.com/apikey",
    keyHint: "Created in Google AI Studio",
    editableUrl: false,
    defaultUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    suggestedModel: "",
    note: "Google sets and changes the free-tier limits, and may use free-tier prompts to improve its products. See your limits in Google AI Studio.",
  },
  {
    id: "groq",
    name: "Groq",
    blurb: "Very fast open models. A free tier is available.",
    cost: "free-tier",
    keyUrl: "https://console.groq.com/keys",
    keyHint: "Starts with gsk_",
    editableUrl: false,
    defaultUrl: "https://api.groq.com/openai/v1",
    suggestedModel: "",
    note: "Groq sets and changes the free-tier limits.",
  },
  {
    id: "omniroute",
    name: "OmniRoute",
    blurb: "An open-source router you run yourself. It switches between the providers you connect to it, free ones first.",
    cost: "self-hosted",
    keyUrl: "https://github.com/diegosouzapw/OmniRoute",
    keyHint: "Create it in OmniRoute: Dashboard → API Keys",
    editableUrl: true,
    defaultUrl: "http://localhost:20128/v1",
    suggestedModel: "",
    note: "Nexart HQ does not install OmniRoute. Run it yourself (MIT license), connect providers in its dashboard, then paste its key here.",
  },
  {
    id: "anthropic",
    name: "Anthropic (Claude)",
    blurb: "Claude models, strong at writing, analysis and code.",
    cost: "paid",
    keyUrl: "https://platform.claude.com/settings/keys",
    keyHint: "Starts with sk-ant-",
    editableUrl: false,
    defaultUrl: "https://api.anthropic.com",
    suggestedModel: "claude-opus-5-6",
  },
  {
    id: "openai",
    name: "OpenAI",
    blurb: "GPT models.",
    cost: "paid",
    keyUrl: "https://platform.openai.com/api-keys",
    keyHint: "Starts with sk-",
    editableUrl: false,
    defaultUrl: "https://api.openai.com/v1",
    suggestedModel: "",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    blurb: "Low-cost models for writing and reasoning.",
    cost: "paid",
    keyUrl: "https://platform.deepseek.com/api_keys",
    keyHint: "Starts with sk-",
    editableUrl: false,
    defaultUrl: "https://api.deepseek.com/v1",
    suggestedModel: "",
  },
  {
    id: "mistral",
    name: "Mistral",
    blurb: "European models, good in French.",
    cost: "paid",
    keyUrl: "https://console.mistral.ai/api-keys",
    keyHint: "From the Mistral console",
    editableUrl: false,
    defaultUrl: "https://api.mistral.ai/v1",
    suggestedModel: "",
  },
  {
    id: "custom",
    name: "Other (OpenAI-compatible)",
    blurb: "Any service that speaks the OpenAI chat format.",
    cost: "paid",
    keyUrl: null,
    keyHint: "The key that service gave you",
    editableUrl: true,
    defaultUrl: "https://",
    suggestedModel: "",
  },
];

export const providerInfo = (id: ProviderId) => PROVIDERS.find((p) => p.id === id) as ProviderInfo;

export const COST_LABEL: Record<CostLabel, string> = {
  "free-models": "Free models",
  "free-tier": "Free tier",
  "self-hosted": "Self-hosted",
  paid: "Paid",
};

/** A model as the provider lists it. `free` is true only from the provider's own price data. */
export interface ModelInfo {
  id: string;
  name: string;
  free: boolean;
  contextLength: number | null;
}

/**
 * With "Free only" on (the default, PRD A4), a model may be used only when
 * it carries the Free badge, or its provider is a free tier or self-hosted.
 */
export function allowedUnderFreeOnly(provider: ProviderId, model: ModelInfo | null): boolean {
  const cost = providerInfo(provider).cost;
  if (cost === "free-tier" || cost === "self-hosted") return true;
  if (cost === "free-models") return model?.free === true || model?.id === "openrouter/free";
  return false;
}

/** Free models first, then by name. */
export function sortModels(list: ModelInfo[]): ModelInfo[] {
  return [...list].sort((a, b) => Number(b.free) - Number(a.free) || a.name.localeCompare(b.name));
}
