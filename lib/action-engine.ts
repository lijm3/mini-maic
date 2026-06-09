/**
 * Mini-MAIC — 动作执行引擎（客户端）
 * ↔ OpenMAIC lib/action/engine.ts
 *
 * ## 职责
 *   将 parser 解析出的 `ParsedAction` 转为可见/可听的 UI 效果。
 *   页面 (app/page.tsx) 注入 React 状态更新函数作为 `ActionHandlers`。
 *
 * ## 两种执行模式（与 lib/types.ts 常量一致）
 *   | 模式            | 动作              | 行为                                   |
 *   |-----------------|-------------------|----------------------------------------|
 *   | SYNCHRONOUS     | speech, wb_draw_text | await 完成后再执行下一个动作        |
 *   | FIRE-AND-FORGET | spotlight         | 立即返回；效果在 EFFECT_AUTO_CLEAR_MS 后自动清除 |
 *
 * ## 在线 vs 离线
 *   OpenMAIC 同一套 ActionEngine 服务 SSE 流式播放与离线回放；
 *   Mini-MAIC 目前仅实现在线路径（浏览器端执行）。
 */

import { EFFECT_AUTO_CLEAR_MS, FIRE_AND_FORGET_ACTIONS } from './types';
import type { ParsedAction } from './types';
import {
  WB_DEFAULT_FONT_SIZE,
  WB_DEFAULT_TEXT_HEIGHT,
  WB_DEFAULT_TEXT_WIDTH,
} from './whiteboard';

/**
 * UI 回调接口 — 由 app/page.tsx 实现并传入 executeAction。
 * 引擎本身不依赖 React，便于单独理解「动作 → 效果」映射。
 */
export interface ActionHandlers {
  /** 在白板画布上追加一段文字（像素坐标，见 lib/whiteboard.ts）。 */
  drawText: (p: {
    content: string;
    x: number;
    y: number;
    width?: number;
    height?: number;
    color?: string;
    fontSize?: number;
  }) => void;
  /** 切换到指定幻灯片（知识点页）。 */
  goSlide: (index: number) => void;
  /** 清除当前页白板板书（切页时调用）。 */
  clearWhiteboard: () => void;
  /** 聚光灯：高亮指定 slide 元素，其余变暗。 */
  spotlight: (elementId: string, dimOpacity: number) => void;
  /** 激光笔：指向 slide 元素中心。 */
  laser?: (elementId: string, color?: string) => void;
  /** 清除聚光灯效果。 */
  clearSpotlight: () => void;
  /** 清除激光笔。 */
  clearLaser?: () => void;
  /** 播放 slide 上的 video 元素并等待结束。 */
  playVideo?: (elementId: string) => Promise<void>;
  /** 朗读旁白；Promise 在「预计读完」时 resolve（同步 pacing 用）。 */
  speak: (text: string) => Promise<void>;
}

/** 安全取 number；非法值回退默认值。 */
const num = (v: unknown, d: number): number => (typeof v === 'number' && isFinite(v) ? v : d);

/** 安全取 string；非字符串回退默认值。 */
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);

/**
 * 可复用的 sleep，供 wb 动画等待与 TTS pacing 使用。
 *
 * @param ms - 等待毫秒数
 * @returns Promise 在指定时间后 resolve
 */
export function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * 执行单个动作。
 *
 * 根据动作类型分派到 ActionHandlers 回调：
 *   - FIRE_AND_FORGET（spotlight、laser）：立即派发，不阻塞队列
 *   - SYNCHRONOUS（speech、wb_draw_text、show_slide）：await 完成后再处理下一动作
 *
 * @param action - parser 产出并经 orchestrator allow-list 过滤后的动作
 * @param h - 页面注入的 UI 回调（白板、聚光灯、TTS 等）
 * @returns Promise 在同步动作完成或火后即忘动作派发后 resolve
 *
 * 调用方（page.tsx）在收到 SSE `action` 事件后 await 此函数，
 * 以保证 speech / wb_draw_text 按顺序播放。
 */
export async function executeAction(action: ParsedAction, h: ActionHandlers): Promise<void> {
  const { actionName: name, params } = action;

  // ── 火后即忘：不阻塞后续事件处理 ──
  if ((FIRE_AND_FORGET_ACTIONS as string[]).includes(name)) {
    if (name === 'spotlight') {
      h.clearLaser?.();
      h.spotlight(str(params.elementId), num(params.dimOpacity, 0.62));
    } else if (name === 'laser') {
      h.clearSpotlight();
      h.laser?.(str(params.elementId), str(params.color, '#ff3b30') || undefined);
      await delay(EFFECT_AUTO_CLEAR_MS);
      h.clearLaser?.();
    }
    return;
  }

  // ── 同步动作：必须 await 完成 ──
  switch (name) {
    case 'speech':
      await h.speak(str(params.text));
      return;

    case 'wb_draw_text':
      h.drawText({
        content: str(params.content),
        x: num(params.x, 20),
        y: num(params.y, 20),
        width: num(params.width, WB_DEFAULT_TEXT_WIDTH),
        height: num(params.height, WB_DEFAULT_TEXT_HEIGHT),
        color: str(params.color, '#333333') || undefined,
        fontSize: num(params.fontSize, WB_DEFAULT_FONT_SIZE),
      });
      // 等待淡入动画落地，与 OpenMAIC ActionEngine 800ms 一致
      await delay(800);
      return;

    case 'show_slide':
      h.goSlide(Math.max(0, Math.floor(num(params.index, 0))));
      h.clearWhiteboard();
      await delay(500);
      return;

    default:
      // 未知动作忽略（服务端 orchestrator 已做 allow-list 过滤）
      return;
  }
}

/**
 * 浏览器 Web Speech API 朗读。
 *
 * 设计说明：
 *   - 许多浏览器在未用户手势前会静音 TTS，因此不能依赖 onend 回调做 pacing
 *   - 改为：后台触发 speak()，同时 await 基于字数的预估时长
 *   - 中文约 70ms/字，上下限 [900ms, 8000ms]
 *
 * ↔ OpenMAIC 使用 lib/audio/* 多 provider TTS 服务
 *
 * @param text - 待朗读旁白；空字符串立即 resolve
 * @returns Promise 在预估朗读时长结束后 resolve（不保证 TTS 实际播完）
 */
export function speakViaBrowser(text: string): Promise<void> {
  const clean = text.trim();
  if (!clean) return Promise.resolve();
  const estMs = Math.min(8000, Math.max(900, clean.length * 70));

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = /[一-鿿]/.test(clean) ? 'zh-CN' : 'en-US';
      window.speechSynthesis.speak(u);
    } catch {
      /* TTS 不可用时仍用 estMs 保持播放节奏 */
    }
  }
  return delay(estMs);
}
