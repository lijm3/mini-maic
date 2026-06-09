/**
 * Mini-MAIC — LLM 结构化 JSON 提取与解析
 * ↔ OpenMAIC lib/generation/json-repair.ts（简化版）
 *
 * ## 职责
 *   从可能含 markdown 围栏、前后杂文的 LLM 响应中定位并解析 JSON 对象/数组；
 *   原生 JSON.parse 失败时回退 jsonrepair。
 *
 * ## 在流水线中的位置
 *   Stage1 planOutlines、Stage2 generateSlideContent 解析 LLM 输出；
 *   与 parse-actions 分工：本模块处理 `{...}` / 大纲结构，后者专用于 script 数组。
 */

import { jsonrepair } from 'jsonrepair';

/**
 * 从 LLM 响应字符串中提取并解析 JSON。
 *
 * 解析策略（按优先级）：
 *   1. markdown 代码块内的 `{` 或 `[` 开头片段
 *   2. 括号深度匹配截取的首个完整 JSON 片段
 *   3. 整段 trim 后直接解析
 *
 * @returns 解析成功返回 T，否则 null
 */
export function parseJsonResponse<T>(response: string): T | null {
  const codeBlockMatches = response.matchAll(/```(?:json)?\s*([\s\S]*?)```/g);
  for (const match of codeBlockMatches) {
    const extracted = match[1].trim();
    if (extracted.startsWith('{') || extracted.startsWith('[')) {
      const result = tryParseJson<T>(extracted);
      if (result !== null) return result;
    }
  }

  const jsonStartArray = response.indexOf('[');
  const jsonStartObject = response.indexOf('{');
  if (jsonStartArray !== -1 || jsonStartObject !== -1) {
    const startIndex =
      jsonStartArray === -1
        ? jsonStartObject
        : jsonStartObject === -1
          ? jsonStartArray
          : Math.min(jsonStartArray, jsonStartObject);

    // 手写括号匹配，尊重字符串转义，截取首个完整 JSON 片段
    let depth = 0;
    let endIndex = -1;
    let inString = false;
    let escapeNext = false;
    const open = response[startIndex];
    const close = open === '[' ? ']' : '}';

    for (let i = startIndex; i < response.length; i++) {
      const char = response[i];
      if (escapeNext) {
        escapeNext = false;
        continue;
      }
      if (char === '\\' && inString) {
        escapeNext = true;
        continue;
      }
      if (char === '"') inString = !inString;
      if (!inString) {
        if (char === open) depth++;
        if (char === close) {
          depth--;
          if (depth === 0) {
            endIndex = i;
            break;
          }
        }
      }
    }
    if (endIndex !== -1) {
      const result = tryParseJson<T>(response.slice(startIndex, endIndex + 1));
      if (result !== null) return result;
    }
  }

  return tryParseJson<T>(response.trim());
}

/**
 * 先 JSON.parse，失败则 jsonrepair 后再 parse。
 */
function tryParseJson<T>(jsonStr: string): T | null {
  try {
    return JSON.parse(jsonStr) as T;
  } catch {
    /* continue */
  }
  try {
    return JSON.parse(jsonrepair(jsonStr)) as T;
  } catch {
    return null;
  }
}
