/**
 * Mini-MAIC — 增量结构化输出解析器
 * ↔ OpenMAIC lib/orchestration/stateless-generate.ts (parseStructuredChunk)
 *
 * ## 问题
 *   智能体 LLM 输出一个 JSON 数组，元素为 text 或 action，且可能边生成边到达。
 *   不能等整个数组闭合才处理 — 需要在每个 chunk 到达时尽快 emit 已完成项。
 *
 * ## 方案
 *   使用 `partial-json` 库解析**不完整** JSON；维护 ParserState 记录已 emit 进度；
 *   对最后一个 text 项做增量 delta（只推送新增后缀）。
 *
 * ## 输出示例
 *   `[{"type":"text","content":"你好"},{"type":"action","name":"spotlight",...}]`
 *
 * ## 与 OpenMAIC 的差异
 *   原版还有 jsonrepair 回退、更精细的 segment 索引；此处保留核心增量逻辑。
 */

import { parse as parsePartial, Allow } from 'partial-json';
import type { ParsedAction } from './types';

/** 解析器跨 chunk 累积的可变状态。每个 agent 回合创建一份新 state。 */
export interface ParserState {
  /** 自 stream 开始累积的原始字符。 */
  buffer: string;
  /** 是否已定位到 JSON 数组开头的 `[`。 */
  jsonStarted: boolean;
  /** 已完整 emit 的数组元素个数（下标 0..emittedItems-1）。 */
  emittedItems: number;
  /**
   * 当前正在流式增长的 text 项，已 emit 的 content 字符数。
   * 用于计算 delta = content.slice(emittedTextLen)。
   */
  emittedTextLen: number;
  /** 数组是否已闭合（见到 `]` 或 finalize 强制完成）。 */
  isDone: boolean;
}

/** 创建初始解析状态。 */
export function createParserState(): ParserState {
  return { buffer: '', jsonStarted: false, emittedItems: 0, emittedTextLen: 0, isDone: false };
}

/** 单次 parse 新产出的有序片段：旁白 text 或 action。 */
export type OrderedEntry =
  | { type: 'text'; text: string }
  | { type: 'action'; action: ParsedAction };

/** parseChunk / finalize 的返回值。 */
export interface ParseResult {
  ordered: OrderedEntry[];
  isDone: boolean;
}

let _actionSeq = 0;

/** 为每个 action 生成唯一 id，供 SSE 与 UI 追踪。 */
function nextActionId(): string {
  return `act-${Date.now()}-${_actionSeq++}`;
}

/** 去掉模型可能包裹的 markdown 代码围栏。 */
function stripFences(s: string): string {
  return s.replace(/```json/gi, '').replace(/```/g, '');
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/**
 * 核心解析逻辑（parseChunk 与 finalize 共用）。
 *
 * @param state - 可变解析状态
 * @param forceComplete - true 时视为数组已闭合（stream 结束时的 flush）
 *
 * 完成度规则：
 *   - 非最后一项：一定 complete
 *   - 最后一项：仅当 arrayClosed 时为 complete
 *   - action 项：必须 complete 才 emit（params 可能不完整）
 *   - text 项：未完成时 emit content 增量 delta
 */
function _parse(state: ParserState, forceComplete: boolean): ParseResult {
  const ordered: OrderedEntry[] = [];

  // 跳过 `[` 前的废话（模型前言、```json 围栏等）
  if (!state.jsonStarted) {
    const cleaned = stripFences(state.buffer);
    const idx = cleaned.indexOf('[');
    if (idx === -1) return { ordered, isDone: false };
    state.buffer = cleaned.slice(idx);
    state.jsonStarted = true;
  }

  const trimmed = stripFences(state.buffer).trimEnd();
  const arrayClosed = forceComplete || trimmed.endsWith(']');

  let arr: unknown;
  try {
    arr = parsePartial(trimmed, Allow.ALL);
  } catch {
    return { ordered, isDone: state.isDone };
  }
  if (!Array.isArray(arr)) return { ordered, isDone: false };

  for (let i = state.emittedItems; i < arr.length; i++) {
    const item = arr[i];
    const isLast = i === arr.length - 1;
    const complete = !isLast || arrayClosed;

    if (!isObj(item)) {
      if (complete) state.emittedItems = i + 1;
      continue;
    }

    if (item.type === 'text') {
      const content = typeof item.content === 'string' ? item.content : '';
      const delta = content.slice(state.emittedTextLen);
      if (delta) ordered.push({ type: 'text', text: delta });
      if (complete) {
        state.emittedItems = i + 1;
        state.emittedTextLen = 0;
      } else {
        state.emittedTextLen = content.length;
      }
    } else if (item.type === 'action') {
      // action 必须等整条 parse 完成，避免 params 半截
      if (!complete || typeof item.name !== 'string') break;
      ordered.push({
        type: 'action',
        action: {
          actionId: nextActionId(),
          actionName: item.name,
          params: isObj(item.params) ? item.params : {},
        },
      });
      state.emittedItems = i + 1;
    } else if (complete) {
      state.emittedItems = i + 1; // 未知 type，跳过
    }
  }

  if (arrayClosed) state.isDone = true;
  return { ordered, isDone: state.isDone };
}

/**
 * 喂入一个 stream chunk，返回**本次新完成**的有序条目。
 * orchestrator 在 for-await textStream 循环中调用。
 */
export function parseChunk(chunk: string, state: ParserState): ParseResult {
  state.buffer += chunk;
  return _parse(state, false);
}

/**
 * stream 结束后调用，强制 flush 尾部未闭合项。
 */
export function finalize(state: ParserState): ParseResult {
  return _parse(state, true);
}
