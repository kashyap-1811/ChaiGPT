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

/** Default Groq model with native tool calling on Groq's free cloud tier. */
export const DEFAULT_GROQ_MODEL =
  process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile";

/** Default OpenAI-compatible base URL for Groq Cloud. */
export const DEFAULT_GROQ_BASE_URL =
  process.env.GROQ_BASE_URL?.trim() || "https://api.groq.com/openai/v1";

/** Default OpenAI model used only when `AI_PROVIDER=openai`. */
export const DEFAULT_OPENAI_MODEL =
  process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";

export type AIProviderKind = "ollama" | "groq" | "openai";

/** Resolves whether the app should use local Ollama, Groq Cloud, or OpenAI. */
export function getAIProviderKind(): AIProviderKind {
  const explicit = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (explicit === "groq") return "groq";
  if (explicit === "openai") return "openai";
  if (explicit === "ollama") return "ollama";

  // On cloud deployments (e.g. Vercel) where OLLAMA_BASE_URL is not set,
  // automatically pick Groq or OpenAI based on whichever key is configured.
  if (!process.env.OLLAMA_BASE_URL && process.env.NODE_ENV === "production") {
    if (process.env.GROQ_API_KEY?.trim()) return "groq";
    if (process.env.OPENAI_API_KEY?.trim()) return "openai";
  }

  return "ollama";
}

/** Returns public-safe metadata about the active model configuration. */
export function getActiveModelInfo(modelOverride?: string | null): {
  provider: AIProviderKind;
  model: string;
  label: string;
} {
  const provider = getAIProviderKind();
  const model =
    modelOverride?.trim() ||
    (provider === "groq"
      ? DEFAULT_GROQ_MODEL
      : provider === "openai"
      ? DEFAULT_OPENAI_MODEL
      : DEFAULT_OLLAMA_MODEL);

  const prefix =
    provider === "groq"
      ? "Groq"
      : provider === "openai"
      ? "OpenAI"
      : "Ollama";

  return {
    provider,
    model,
    label: `${prefix} · ${model}`,
  };
}

/**
 * Returns a Chat Completions language model instance backed by local Ollama,
 * Groq Cloud (free OpenAI-compatible API for Vercel/cloud deployments), or OpenAI.
 *
 * Uses `.chat(...)` deliberately because `@ai-sdk/openai` v4 defaults to the
 * OpenAI Responses API (`/v1/responses`), which Ollama and Groq do not implement.
 *
 * @param modelId - Optional per-conversation model override.
 */
export function getChatModel(modelId?: string | null) {
  const provider = getAIProviderKind();

  if (provider === "groq") {
    const apiKey = process.env.GROQ_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        "GROQ_API_KEY is not set. Add your Groq API key in environment variables."
      );
    }

    const groqClient = createOpenAI({
      name: "groq",
      baseURL: DEFAULT_GROQ_BASE_URL,
      apiKey,
    });

    return groqClient.chat(modelId?.trim() || DEFAULT_GROQ_MODEL);
  }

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
