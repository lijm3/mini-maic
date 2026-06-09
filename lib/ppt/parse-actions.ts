/**
 * Mini-MAIC — Stage2b 讲解脚本 JSON 解析
 * ↔ OpenMAIC action-parser.ts
 *
 * ## 职责
 *   从 SLIDE_ACTIONS LLM 原始输出中提取 JSON 数组，
 *   映射为 OutputItem[]（text / action），丢弃无效项。
 *
 * ## 在流水线中的位置
 *   generate-slide-actions 在 callLLM 之后、validateSlideScript 之前调用。
 */

import { jsonrepair } from 'jsonrepair';
import type { OutputItem } from '@/lib/types';

/** 去掉模型可能包裹的 markdown 代码围栏。 */
function stripCodeFences(text: string): string {
  return text.replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?\s*```\s*$/i, '');
}

/**
 * 解析讲解脚本 LLM 输出为 OutputItem 数组。
 *
 * 提取首个 `[` 到最后一个 `]` 之间的 JSON；解析失败时尝试 jsonrepair。
 * 仅保留 type=text（非空 content）与 type=action（含 name）的项。
 *
 * @param raw - callLLM 返回的原始字符串
 */
export function parseSlideScript(raw: string): OutputItem[] {
  const cleaned = stripCodeFences(raw.trim());
  const startIdx = cleaned.indexOf('[');
  const endIdx = cleaned.lastIndexOf(']');
  if (startIdx === -1) return [];

  const jsonStr = endIdx > startIdx ? cleaned.slice(startIdx, endIdx + 1) : cleaned.slice(startIdx);

  let items: unknown[];
  try {
    items = JSON.parse(jsonStr);
  } catch {
    try {
      items = JSON.parse(jsonrepair(jsonStr));
    } catch {
      return [];
    }
  }

  if (!Array.isArray(items)) return [];

  const out: OutputItem[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || !('type' in item)) continue;
    const rec = item as Record<string, unknown>;
    if (rec.type === 'text' && typeof rec.content === 'string' && rec.content.trim()) {
      out.push({ type: 'text', content: rec.content.trim() });
    } else if (rec.type === 'action' && typeof rec.name === 'string') {
      out.push({
        type: 'action',
        name: rec.name,
        params: (rec.params as Record<string, unknown>) ?? {},
      });
    }
  }
  return out;
}
