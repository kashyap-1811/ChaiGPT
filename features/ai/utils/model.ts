import { createOpenAI, openai } from "@ai-sdk/openai";

/**
 * Default local Ollama model — lightweight (~1.9 GB) with native tool-calling
 * support, well-suited for Apple Silicon MacBook Air systems with 16 GB RAM.
 */
export const DEFAULT_OLLAMA_MODEL =
  process.env.OLLAMA_MODEL?.trim() || "qwen2.5:3b";

/** Default OpenAI-compatible base URL for a local Ollama instance. */
export const DEFAULT_OLLAMA_BASE_URL =
  process.env.OLLAMA_BASE_URL?.trim() || "http://localhost:11434/v1";

/** Default OpenAI model used only when `AI_PROVIDER=openai` (e.g. cloud deploy). */
export const DEFAULT_OPENAI_MODEL =
  process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";

export type AIProviderKind = "ollama" | "openai";

/** Resolves whether the app should use local/remote Ollama or OpenAI. */
export function getAIProviderKind(): AIProviderKind {
  const explicit = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (explicit === "openai") return "openai";
  if (explicit === "ollama") return "ollama";

  // In cloud deployments where no OLLAMA_BASE_URL is configured but OPENAI_API_KEY is set,
  // automatically fall back to OpenAI so live deployments work out of the box.
  if (
    !process.env.OLLAMA_BASE_URL &&
    process.env.OPENAI_API_KEY &&
    process.env.NODE_ENV === "production"
  ) {
    return "openai";
  }

  return "ollama";
}

/** Returns public-safe metadata about the active model configuration. */
export function getActiveModelInfo(modelOverride?: string | null) {
  const provider = getAIProviderKind();
  const model =
    modelOverride?.trim() ||
    (provider === "openai" ? DEFAULT_OPENAI_MODEL : DEFAULT_OLLAMA_MODEL);

  return {
    provider,
    model,
    label: provider === "ollama" ? `Ollama · ${model}` : `OpenAI · ${model}`,
  };
}

/**
 * Returns a Chat Completions language model instance backed by Ollama
 * (via its OpenAI-compatible `/v1/chat/completions` endpoint) or OpenAI.
 *
 * Uses `.chat(...)` deliberately because `@ai-sdk/openai` v4 defaults to the
 * OpenAI Responses API (`/v1/responses`), which Ollama does not implement.
 *
 * @param modelId - Optional per-conversation model override.
 */
export function getChatModel(modelId?: string | null) {
  const provider = getAIProviderKind();

  if (provider === "openai") {
    return openai.chat(modelId?.trim() || DEFAULT_OPENAI_MODEL);
  }

  const ollamaClient = createOpenAI({
    name: "ollama",
    baseURL: DEFAULT_OLLAMA_BASE_URL,
    apiKey: process.env.OLLAMA_API_KEY?.trim() || "ollama",
  });

  return ollamaClient.chat(modelId?.trim() || DEFAULT_OLLAMA_MODEL);
}
