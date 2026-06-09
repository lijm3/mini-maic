/**
 * Mini-MAIC — 多生产者模型配置
 *
 * 从 `.env.local` 加载分类 provider：
 *   - default（PRODUCER / OPENAI_*）→ Stage1、导演、课堂 Agent
 *   - inference（INFERENCE_1..N）→ Stage 2a + 2b，并发数 = 槽位数量
 *   - image（IMAGE_PRODUCER_*）→ 预留 AI 生图
 *   - video（VIDEO_PRODUCER_*）→ 预留 AI 生视频
 */

import { pickEnv, pickEnvFirst } from './env-local';

/** 模型用途分类 */
export type ModelCategory = 'default' | 'inference' | 'image' | 'video';

/** 单个 OpenAI 兼容端点配置 */
export interface ModelProviderConfig {
  id: string;
  name: string;
  category: ModelCategory;
  apiKey: string;
  baseURL: string;
  model: string;
}

function normalizeBaseURL(url: string): string {
  return url.replace(/\/+$/, '');
}

function slotEnv(prefix: string, key: string): string | undefined {
  return pickEnv(`${prefix}_${key}`);
}

/** 解析 PRODUCER_* 或 OPENAI_* 作为默认文本生产者 */
export function loadDefaultProducer(): ModelProviderConfig {
  const apiKey = pickEnvFirst(['PRODUCER_API_KEY', 'MINI_MAIC_API_KEY', 'OPENAI_API_KEY']);
  if (!apiKey) {
    throw new Error(
      '未配置 PRODUCER_API_KEY 或 OPENAI_API_KEY，请复制 .env.local.example 并填写默认生产者。',
    );
  }
  return {
    id: 'producer-default',
    name: pickEnv('PRODUCER_NAME', '默认生产者') ?? '默认生产者',
    category: 'default',
    apiKey,
    baseURL: normalizeBaseURL(
      pickEnvFirst(['PRODUCER_BASE_URL', 'MINI_MAIC_BASE_URL', 'OPENAI_BASE_URL'], 'https://api.openai.com/v1')!,
    ),
    model: pickEnvFirst(['PRODUCER_MODEL', 'MINI_MAIC_MODEL'], 'gpt-4o-mini')!,
  };
}

/**
 * 扫描 INFERENCE_1 .. INFERENCE_N 槽位（N 连续，遇空槽停止）。
 * 若未配置任何 INFERENCE_*，回退为 [loadDefaultProducer()] 单槽。
 */
export function loadInferenceProviders(): ModelProviderConfig[] {
  const providers: ModelProviderConfig[] = [];
  const fallback = loadDefaultProducer();

  for (let i = 1; i <= 16; i++) {
    const prefix = `INFERENCE_${i}`;
    const apiKey = slotEnv(prefix, 'API_KEY');
    const model = slotEnv(prefix, 'MODEL');
    if (!apiKey && !model) break;

    providers.push({
      id: `inference-${i}`,
      name: slotEnv(prefix, 'NAME') ?? `推理-${i}`,
      category: 'inference',
      apiKey: apiKey ?? fallback.apiKey,
      baseURL: normalizeBaseURL(
        slotEnv(prefix, 'BASE_URL') ?? fallback.baseURL,
      ),
      model: model ?? fallback.model,
    });
  }

  if (providers.length === 0) {
    return [{ ...fallback, id: 'inference-1', name: '推理-1（默认）', category: 'inference' }];
  }
  return providers;
}

/** Stage2 最大并发 = 推理槽位数 */
export function getInferenceConcurrency(): number {
  return loadInferenceProviders().length;
}

/** 按槽位下标取推理 provider（0-based，用于 worker slot） */
export function getInferenceProvider(slot: number): ModelProviderConfig {
  const pool = loadInferenceProviders();
  return pool[slot % pool.length];
}

/** 图片生产者；未配置时返回 null */
export function loadImageProducer(): ModelProviderConfig | null {
  const apiKey = pickEnv('IMAGE_PRODUCER_API_KEY');
  if (!apiKey) return null;
  const fallback = loadDefaultProducer();
  return {
    id: 'image-producer',
    name: pickEnv('IMAGE_PRODUCER_NAME', '图片生产者') ?? '图片生产者',
    category: 'image',
    apiKey,
    baseURL: normalizeBaseURL(pickEnv('IMAGE_PRODUCER_BASE_URL') ?? fallback.baseURL),
    model: pickEnv('IMAGE_PRODUCER_MODEL') ?? fallback.model,
  };
}

/** 视频生产者；未配置时返回 null */
export function loadVideoProducer(): ModelProviderConfig | null {
  const apiKey = pickEnv('VIDEO_PRODUCER_API_KEY');
  if (!apiKey) return null;
  const fallback = loadDefaultProducer();
  return {
    id: 'video-producer',
    name: pickEnv('VIDEO_PRODUCER_NAME', '视频生产者') ?? '视频生产者',
    category: 'video',
    apiKey,
    baseURL: normalizeBaseURL(pickEnv('VIDEO_PRODUCER_BASE_URL') ?? fallback.baseURL),
    model: pickEnv('VIDEO_PRODUCER_MODEL') ?? fallback.model,
  };
}

/** 启动时日志 / 调试：列出已加载生产者（不含密钥） */
export function summarizeProviders(): {
  default: ModelProviderConfig;
  inference: ModelProviderConfig[];
  inferenceConcurrency: number;
  image: ModelProviderConfig | null;
  video: ModelProviderConfig | null;
} {
  return {
    default: loadDefaultProducer(),
    inference: loadInferenceProviders(),
    inferenceConcurrency: getInferenceConcurrency(),
    image: loadImageProducer(),
    video: loadVideoProducer(),
  };
}

/** 供 API 返回给前端的脱敏摘要 */
export function summarizeProvidersPublic() {
  const s = summarizeProviders();
  return {
    inferenceConcurrency: s.inferenceConcurrency,
    default: { name: s.default.name, model: s.default.model },
    inference: s.inference.map((p) => ({ id: p.id, name: p.name, model: p.model })),
    image: s.image ? { name: s.image.name, model: s.image.model } : null,
    video: s.video ? { name: s.video.name, model: s.video.model } : null,
  };
}

