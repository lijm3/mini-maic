/**
 * Mini-MAIC — 统一 LLM 调用层
 *
 * 使用 OpenAI 兼容 `/responses` 端点，body 为 `{ model, input }`。
 * 幻灯片生成质量与渲染/后处理有关，不在此模块处理。
 */

import { pickEnv, readEnvLocal } from './env-local';
import { loadDefaultProducer, type ModelProviderConfig } from './model-providers';

const DEFAULT_TIMEOUT_MS = 120_000;

export interface LLMConfig {
  apiKey: string;
  baseURL: string;
  model: string;
}

function providerToConfig(provider: ModelProviderConfig): LLMConfig {
  return {
    apiKey: provider.apiKey,
    baseURL: provider.baseURL,
    model: provider.model,
  };
}

function formatEndpointLabel(config: LLMConfig, provider?: ModelProviderConfig): string {
  const name = provider?.name ?? '默认生产者';
  const id = provider?.id ?? 'producer-default';
  return `${name} (${id}) @ ${config.baseURL} · model=${config.model}`;
}

interface TextStreamResult {
  textStream: AsyncIterable<string>;
}

let requestSeq = 0;

function getConfig(provider?: ModelProviderConfig): LLMConfig {
  if (provider) return providerToConfig(provider);

  const defaultProducer = loadDefaultProducer();
  const local = readEnvLocal();
  const systemKey = process.env.PRODUCER_API_KEY ?? process.env.MINI_MAIC_API_KEY ?? process.env.OPENAI_API_KEY;
  const localKey = local.PRODUCER_API_KEY ?? local.MINI_MAIC_API_KEY ?? local.OPENAI_API_KEY;
  if (localKey && systemKey && localKey !== systemKey) {
    console.warn('[llm] Using API key from .env.local (system env differs)', {
      localHint: maskKey(localKey),
      systemHint: maskKey(systemKey),
    });
  }
  return providerToConfig(defaultProducer);
}

function buildInput(system: string, prompt: string): string {
  return [`System:\n${system.trim()}`, `User:\n${prompt.trim()}`].join('\n\n');
}

function resolveTimeoutMs(): number {
  const raw = pickEnv('LLM_TIMEOUT_MS');
  const n = raw ? Number(raw) : DEFAULT_TIMEOUT_MS;
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_TIMEOUT_MS;
}

function mergeAbortSignals(primary?: AbortSignal, timeoutMs?: number): AbortSignal {
  const ms = timeoutMs ?? resolveTimeoutMs();
  const timeoutSignal = AbortSignal.timeout(ms);
  if (!primary) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([primary, timeoutSignal]);
  }
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  primary.addEventListener('abort', onAbort);
  timeoutSignal.addEventListener('abort', onAbort);
  return controller.signal;
}

async function requestResponses(params: {
  system: string;
  prompt: string;
  signal?: AbortSignal;
  provider?: ModelProviderConfig;
}): Promise<string> {
  const config = getConfig(params.provider);
  const requestId = `llm-${Date.now()}-${requestSeq++}`;
  const endpoint = formatEndpointLabel(config, params.provider);
  const requestUrl = `${config.baseURL}/responses`;
  const input = buildInput(params.system, params.prompt);

  const timeoutMs = resolveTimeoutMs();
  const signal = mergeAbortSignals(params.signal, timeoutMs);
  const startedAt = Date.now();

  console.log(`[${requestId}] LLM request`, {
    endpoint,
    baseURL: config.baseURL,
    url: requestUrl,
    model: config.model,
    inputChars: input.length,
    timeoutMs,
  });
  console.log(`[${requestId}] system prompt:\n${params.system}`);
  console.log(`[${requestId}] user prompt:\n${params.prompt}`);
  console.log(`[${requestId}] waiting for response…`);

  let res: Response;
  try {
    res = await fetch(requestUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ model: config.model, input }),
      signal,
    });
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    const reason = err instanceof Error ? err.message : String(err);
    const timedOut = signal.aborted && /timeout|aborted/i.test(reason);
    console.error(`[${requestId}] LLM network error`, {
      endpoint,
      baseURL: config.baseURL,
      elapsedMs,
      timedOut,
      reason,
    });
    const hint = timedOut
      ? `timeout after ${timeoutMs}ms — 可在 .env.local 设置 LLM_TIMEOUT_MS=180000 延长`
      : reason;
    throw new Error(`LLM request failed [${endpoint}]: ${hint}`);
  }

  const bodyText = await res.text();
  let body: unknown = bodyText;
  try {
    body = JSON.parse(bodyText);
  } catch {
    /* keep raw */
  }

  if (!res.ok) {
    const message = extractErrorMessage(body) || bodyText || `${res.status} ${res.statusText}`;
    console.error(`[${requestId}] LLM error`, {
      endpoint,
      baseURL: config.baseURL,
      status: res.status,
      message,
    });
    throw new Error(`LLM request failed [${endpoint}]: ${message}`);
  }

  const text = extractText(body);
  console.log(`[${requestId}] LLM response`, {
    endpoint,
    baseURL: config.baseURL,
    elapsedMs: Date.now() - startedAt,
    textChars: text.length,
    textPreview: preview(text),
  });
  return text;
}

function extractErrorMessage(body: unknown): string | undefined {
  if (!isObj(body)) return undefined;
  const error = body.error;
  if (isObj(error) && typeof error.message === 'string') return error.message;
  if (typeof body.message === 'string') return body.message;
  return undefined;
}

function extractText(body: unknown): string {
  if (typeof body === 'string') return body;
  if (!isObj(body)) return '';

  if (typeof body.output_text === 'string') return body.output_text;
  if (typeof body.text === 'string') return body.text;

  const output = body.output;
  if (Array.isArray(output)) {
    const parts: string[] = [];
    for (const item of output) {
      if (!isObj(item)) continue;
      const content = item.content;
      if (typeof content === 'string') {
        parts.push(content);
      } else if (Array.isArray(content)) {
        for (const part of content) {
          if (!isObj(part)) continue;
          if (typeof part.text === 'string') parts.push(part.text);
          else if (typeof part.output_text === 'string') parts.push(part.output_text);
        }
      }
    }
    if (parts.length) return parts.join('');
  }

  const choices = body.choices;
  if (Array.isArray(choices)) {
    const first = choices[0];
    if (isObj(first)) {
      if (typeof first.text === 'string') return first.text;
      if (isObj(first.message) && typeof first.message.content === 'string') {
        return first.message.content;
      }
    }
  }

  return '';
}

function preview(text: string): string {
  return text.replace(/\s+/g, ' ').slice(0, 500);
}

function maskKey(key: string): string {
  if (key.length <= 12) return `<too-short len=${key.length}>`;
  return `${key.slice(0, 6)}...${key.slice(-4)} len=${key.length}`;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

export async function callLLM(params: {
  system: string;
  prompt: string;
  signal?: AbortSignal;
  provider?: ModelProviderConfig;
  maxOutputTokens?: number;
  retries?: number;
  validate?: (text: string) => boolean;
}): Promise<string> {
  void params.maxOutputTokens;
  const maxAttempts = (params.retries ?? 0) + 1;
  const validate = params.validate;
  let lastText = '';

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const text = await requestResponses(params);
    lastText = text;
    if (!validate || validate(text)) return text;
    console.warn(`[llm] validation failed (${attempt}/${maxAttempts}), retrying…`);
  }
  return lastText;
}

export function streamLLM(params: {
  system: string;
  prompt: string;
  signal?: AbortSignal;
  provider?: ModelProviderConfig;
}): TextStreamResult {
  return {
    textStream: (async function* () {
      yield await requestResponses(params);
    })(),
  };
}
