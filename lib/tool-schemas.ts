/**
 * Mini-MAIC — 智能体可用动作的自然语言说明
 * ↔ OpenMAIC lib/tool-schemas.ts
 *
 * ## 职责
 *   按智能体 `allowedActions` 过滤并生成注入 system 提示词的动作描述列表，
 *   使模型知晓 spotlight、laser、白板、切页等参数的语义与约束。
 *
 * ## OpenMAIC 映射
 *   getActionDescriptions → 原版按 tool schema 生成 prompt 段落；此处为精简静态文案表。
 *
 * ## 与 OpenMAIC 的差异
 *   未从 JSON Schema 动态生成，仅维护 DESCRIPTIONS 常量；speech 动作不写入描述。
 */
import type { ActionType } from './types';

const DESCRIPTIONS: Record<string, string> = {
  spotlight:
    'Focus attention on a single key element by dimming everything else. Use sparingly — max 1-2 per response. Parameters: { elementId: string, dimOpacity?: number }',
  laser:
    'Point at an element with a laser pointer effect. Parameters: { elementId: string, color?: string }',
  wb_draw_text:
    'Add text to the whiteboard. Parameters: { content: string, x: number, y: number, width?: number, height?: number, fontSize?: number, color?: string, elementId?: string }',
  show_slide:
    'Switch to another slide. Parameters: { index: number } (0-based). Use after finishing the current slide.',
  play_video:
    'Start playback of a video element on the current slide. Synchronous — blocks until finished. Parameters: { elementId: string }',
};

/**
 * 根据允许的动作类型生成 markdown 列表，供 agent system 模板占位符使用。
 *
 * @param allowedActions - 该智能体可调用的动作名列表
 * @returns 每行 `- actionName: 描述`；无动作时返回纯口播提示
 */
export function getActionDescriptions(allowedActions: ActionType[]): string {
  if (allowedActions.length === 0) {
    return 'You have no actions available. You can only speak to students.';
  }
  const lines = allowedActions
    .filter((a) => a !== 'speech' && DESCRIPTIONS[a])
    .map((a) => `- ${a}: ${DESCRIPTIONS[a]}`);
  return lines.join('\n');
}
