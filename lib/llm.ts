/**
 * Mini-MAIC — Unified LLM Call Layer
 * ↔ OpenMAIC lib/ai/llm.ts (callLLM / streamLLM) + lib/ai/providers.ts (provider registry).
 *
 * The real project funnels EVERY LLM call through llm.ts so thinking-config,
 * provider-options, and logging are applied uniformly. We keep that
 * single-call-site discipline, minus the thinking/provider matrix.
 *
 * Provider: one OpenAI-compatible client built from env. This mirrors OpenMAIC's
 * "native SDKs for the big 3, OpenAI-compatible adapter for everyone else" — here
 * we ship only the adapter, which already covers OpenAI / DeepSeek / Qwen / Kimi /
 * Ollama / … (anything speaking the OpenAI chat-completions API).
 */

import { createOpenAI } from '@ai-sdk/openai';
import { generateText, streamText } from 'ai';
import type { LanguageModel } from 'ai';

let _model: LanguageModel | null = null;

/** Resolve the model once from env. ↔ lib/server/resolve-model.ts */
export function getModel(): LanguageModel {
  if (_model) return _model;
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'OPENAI_API_KEY is not set. Copy .env.local.example → .env.local and fill it in.',
    );
  }
  const openai = createOpenAI({
    apiKey,
    baseURL: process.env.OPENAI_BASE_URL || undefined,
  });
  const modelId = process.env.MINI_MAIC_MODEL || 'gpt-4o-mini';
  _model = openai(modelId);
  return _model;
}

/** Non-streaming call (used by the director). ↔ llm.ts callLLM (sans retry/thinking). */
export async function callLLM(params: {
  system: string;
  prompt: string;
  signal?: AbortSignal;
}): Promise<string> {
  const result = await generateText({
    model: getModel(),
    system: params.system,
    prompt: params.prompt,
    abortSignal: params.signal,
  });
  return result.text;
}

/** Streaming call (used by agent generation). Returns the AI SDK result; the
 *  caller iterates `.textStream`. ↔ llm.ts streamLLM. */
export function streamLLM(params: { system: string; prompt: string; signal?: AbortSignal }) {
  return streamText({
    model: getModel(),
    system: params.system,
    prompt: params.prompt,
    abortSignal: params.signal,
  });
}
