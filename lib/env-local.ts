/**
 * Mini-MAIC — 本地环境变量读取
 *
 * 职责：绕过 Next.js 对环境变量的合并策略，优先使用项目根目录 `.env.local`。
 *
 * 背景问题：
 *   Next.js 启动时，若 OS/Shell 已设置 `OPENAI_API_KEY`，则 `.env.local` 中的
 *   同名变量**不会**覆盖系统值。这会导致 dev 服务用了错误的 key，而
 *   `examples/call-model.mjs`（直接读文件）却能正常工作。
 *
 * 使用方：`lib/llm.ts` 的 `getConfig()`。
 */

import fs from 'node:fs';
import path from 'node:path';

/** 解析结果缓存，避免每次 LLM 请求都读磁盘。 */
let cached: Record<string, string> | null = null;
/** 与 cached 对应的 `.env.local` mtime；文件变更后自动失效缓存。 */
let cachedMtimeMs = 0;

/**
 * 解析项目根目录下的 `.env.local` 文件。
 *
 * 规则：
 *   - 忽略空行和以 `#` 开头的注释行
 *   - 只处理 `KEY=VALUE` 形式（KEY 为大写字母/下划线）
 *   - 不做引号剥离或变量展开（与示例文件格式一致即可）
 *   - 文件 mtime 变化时重新解析（改 INFERENCE_* 槽位后无需重启 dev）
 *
 * @returns 键值对字典；文件不存在或读失败时返回 `{}`
 */
export function readEnvLocal(): Record<string, string> {
  try {
    const envPath = path.join(process.cwd(), '.env.local');
    if (!fs.existsSync(envPath)) {
      cached = {};
      cachedMtimeMs = 0;
      return cached;
    }
    const mtimeMs = fs.statSync(envPath).mtimeMs;
    if (cached && mtimeMs === cachedMtimeMs) return cached;

    cachedMtimeMs = mtimeMs;
    cached = {};
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      cached[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
  } catch {
    // 读取失败时静默降级，由 pickEnv 回退到 process.env
    cached = cached ?? {};
  }
  return cached ?? {};
}

/**
 * 按优先级读取单个环境变量：`.env.local` > `process.env` > `fallback`。
 *
 * @param key - 变量名，如 `OPENAI_API_KEY`
 * @param fallback - 可选默认值
 */
export function pickEnv(key: string, fallback?: string): string | undefined {
  const local = readEnvLocal()[key];
  if (local) return local;
  return process.env[key] ?? fallback;
}

/**
 * 依次尝试多个变量名，返回第一个非空值。
 *
 * 典型用法：
 *   `pickEnvFirst(['MINI_MAIC_API_KEY', 'OPENAI_API_KEY'])`
 *   允许项目专用变量名，同时兼容通用 OpenAI 命名。
 *
 * @param keys - 按优先级排列的变量名列表
 * @param fallback - 全部未命中时的默认值
 */
export function pickEnvFirst(keys: string[], fallback?: string): string | undefined {
  for (const key of keys) {
    const v = pickEnv(key);
    if (v?.trim()) return v.trim();
  }
  return fallback;
}
