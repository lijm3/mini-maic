/**
 * Mini-MAIC — 白板文字块自动布局
 * ↔ OpenMAIC lib/whiteboard 布局规则 + prompts/snippets/whiteboard-reference.md
 *
 * ## 职责
 *   根据文字内容估算 wb_draw_text 高度；在左右双列画布上解析最终坐标，
 *   避免与同列/全局已有块重叠；格式化已有白板块供 agent 状态上下文使用。
 *
 * ## OpenMAIC 映射
 *   - estimateWbTextHeight → 按字号与列宽估算多行文字像素高度
 *   - resolveWbPlacement → action-engine 执行 wb_draw_text 前的位置修正
 *   - formatWhiteboardState → 注入 prompt 的白板元素清单
 *
 * ## 与 OpenMAIC 的差异
 *   固定左右双列与安全区常量，无更复杂的流式排版或用户拖拽回写。
 */
import {
  WB_CANVAS_HEIGHT,
  WB_CANVAS_WIDTH,
  WB_DEFAULT_FONT_SIZE,
  WB_DEFAULT_TEXT_HEIGHT,
  WB_DEFAULT_TEXT_WIDTH,
} from './whiteboard';

/** 白板上一个文字块的轴对齐包围矩形（像素坐标）。 */
export interface WbRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** wb_draw_text 动作的原始参数，resolveWbPlacement 会补全 width/height。 */
export interface WbDrawParams {
  content: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  fontSize?: number;
}

const STACK_GAP = 30;
const SAFE_TOP = 20;
const SAFE_BOTTOM = 543;
const LEFT_COL_X = 40;
const RIGHT_COL_X = 520;
const COL_WIDTH = 440;

/**
 * 根据文字内容、列宽与字号估算多行文本框高度（像素）。
 *
 * 按中英文字符宽度差异折行；含行高系数与内边距。
 *
 * @param content - 待绘制文字（可含换行）
 * @param width - 文本框宽度
 * @param fontSize - 字号，默认 WB_DEFAULT_FONT_SIZE
 */
export function estimateWbTextHeight(
  content: string,
  width: number,
  fontSize = WB_DEFAULT_FONT_SIZE,
): number {
  const paddingY = 12;
  const lineHeight = 1.45;
  const innerWidth = Math.max(80, width - 20);
  const charWidth = fontSize * (/[\u4e00-\u9fff]/.test(content) ? 0.95 : 0.55);
  const charsPerLine = Math.max(1, Math.floor(innerWidth / charWidth));

  const lines = content.split('\n');
  let lineCount = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    lineCount += trimmed ? Math.max(1, Math.ceil(trimmed.length / charsPerLine)) : 1;
  }

  return Math.ceil(lineCount * fontSize * lineHeight + paddingY) + 6;
}

function overlap(a: WbRect, b: WbRect, margin = 8): boolean {
  return !(
    a.x + a.width + margin <= b.x ||
    b.x + b.width + margin <= a.x ||
    a.y + a.height + margin <= b.y ||
    b.y + b.height + margin <= a.y
  );
}

function columnOf(x: number): 'left' | 'right' {
  return x < WB_CANVAS_WIDTH / 2 ? 'left' : 'right';
}

function columnX(col: 'left' | 'right'): number {
  return col === 'left' ? LEFT_COL_X : RIGHT_COL_X;
}

/** 取某列已有块的最底 y + height */
function columnBottom(existing: WbRect[], col: 'left' | 'right'): number {
  const inCol = existing.filter((e) => columnOf(e.x) === col);
  if (inCol.length === 0) return SAFE_TOP;
  return Math.max(...inCol.map((e) => e.y + e.height));
}

/**
 * 解析 wb_draw_text 的最终放置矩形：估高 + 双列堆叠 + 全局防重叠。
 *
 * 先按请求 x 判定左右列；与同列块重叠则堆至列底；仍重叠则继续下移；
 * 超出安全底边时换列重试；最终 y 钳制在画布安全区内。
 *
 * @param existing - 画布上已有文字块的矩形列表
 * @param raw - 模型给出的 wb_draw_text 原始参数
 */
export function resolveWbPlacement(existing: WbRect[], raw: WbDrawParams): WbRect {
  const width = Math.min(raw.width ?? WB_DEFAULT_TEXT_WIDTH, COL_WIDTH);
  const fontSize = raw.fontSize ?? WB_DEFAULT_FONT_SIZE;
  const estHeight = estimateWbTextHeight(raw.content, width, fontSize);
  const height = Math.max(estHeight, raw.height ?? WB_DEFAULT_TEXT_HEIGHT, 36);

  let col = columnOf(raw.x);
  let x = columnX(col);
  let y = Math.max(SAFE_TOP, raw.y);

  const make = (): WbRect => ({ x, y, width, height });

  // 与同列已有块重叠 → 堆到列底
  const colItems = existing.filter((e) => columnOf(e.x) === col);
  if (colItems.some((e) => overlap(make(), e))) {
    y = columnBottom(existing, col) + STACK_GAP;
  }

  // 仍与任意块重叠 → 继续下移
  let candidate = make();
  let guard = 0;
  while (existing.some((e) => overlap(candidate, e)) && guard < 20) {
    y += height + STACK_GAP;
    candidate = make();
    guard++;
  }

  // 超出画布 → 换列
  if (candidate.y + candidate.height > SAFE_BOTTOM) {
    const altCol = col === 'left' ? 'right' : 'left';
    x = columnX(altCol);
    col = altCol;
    y = columnBottom(existing, col) + STACK_GAP;
    candidate = make();
    guard = 0;
    while (existing.some((e) => overlap(candidate, e)) && guard < 20) {
      y += height + STACK_GAP;
      candidate = make();
      guard++;
    }
  }

  // 最终 clamp
  y = Math.min(y, Math.max(SAFE_TOP, SAFE_BOTTOM - height));

  return { x, y, width, height };
}

/**
 * 将已有白板块格式化为多行清单，供注入智能体 prompt 或调试输出。
 *
 * @param blocks - 各文字块的位置与尺寸
 * @param contents - 与 blocks 下标对应的内容预览（超长截断）
 */
export function formatWhiteboardState(blocks: WbRect[], contents: string[]): string {  if (blocks.length === 0) return '(白板为空)';
  return blocks
    .map((b, i) => {
      const preview = (contents[i] ?? '').replace(/\s+/g, ' ').slice(0, 36);
      return `- (${b.x},${b.y}) ${b.width}×${b.height} "${preview}"`;
    })
    .join('\n');
}
