/**
 * Mini-MAIC — 白板坐标系
 *
 * 与 OpenMAIC 对齐：逻辑画布 1000×563 像素（16:9）。
 * ↔ OpenMAIC lib/prompts/snippets/whiteboard-reference.md
 *
 * 模型输出的 `wb_draw_text` 使用像素坐标 (x, y, width, height)；
 * 浏览器白板容器用 CSS 百分比布局，本模块负责两者之间的换算。
 *
 * 使用方：
 *   - `lib/prompts.ts` — 写入 prompt 中的画布尺寸与默认值
 *   - `lib/action-engine.ts` — 缺省 width/height/fontSize
 *   - `app/page.tsx` — 渲染时 `wbToPercent` / `wbSizeToPercent`
 */

/** 逻辑画布宽度（像素），与 OpenMAIC 一致。 */
export const WB_CANVAS_WIDTH = 1000;

/** 逻辑画布高度（像素），与 OpenMAIC 一致。 */
export const WB_CANVAS_HEIGHT = 563;

/** `wb_draw_text` 默认文字框宽度。 */
export const WB_DEFAULT_TEXT_WIDTH = 400;

/** `wb_draw_text` 默认文字框高度。 */
export const WB_DEFAULT_TEXT_HEIGHT = 100;

/** `wb_draw_text` 默认字号。 */
export const WB_DEFAULT_FONT_SIZE = 18;

/**
 * 将逻辑像素坐标 (x, y) 转为 CSS 百分比 `left` / `top`。
 *
 * 超出画布范围的值会被 clamp 到 [0, 画布尺寸]，防止元素飞出可视区。
 *
 * @param x - 逻辑横坐标（0 ~ WB_CANVAS_WIDTH）
 * @param y - 逻辑纵坐标（0 ~ WB_CANVAS_HEIGHT）
 * @returns 可用于 style.left / style.top 的百分比字符串
 *
 * @example
 *   wbToPercent(500, 100) → { left: '50%', top: '17.76%' }
 */
export function wbToPercent(x: number, y: number): { left: string; top: string } {
  return {
    left: `${(clamp(x, 0, WB_CANVAS_WIDTH) / WB_CANVAS_WIDTH) * 100}%`,
    top: `${(clamp(y, 0, WB_CANVAS_HEIGHT) / WB_CANVAS_HEIGHT) * 100}%`,
  };
}

/**
 * 将逻辑像素尺寸 (width, height) 转为 CSS 百分比宽高。
 *
 * 用于限制文字框在响应式白板内的占位范围；超出画布的值同样会被 clamp。
 *
 * @param width - 逻辑宽度（像素）
 * @param height - 逻辑高度（像素）
 * @returns 可用于 style.width / style.height 的百分比字符串
 */
export function wbSizeToPercent(width: number, height: number): { width: string; height: string } {
  return {
    width: `${(clamp(width, 0, WB_CANVAS_WIDTH) / WB_CANVAS_WIDTH) * 100}%`,
    height: `${(clamp(height, 0, WB_CANVAS_HEIGHT) / WB_CANVAS_HEIGHT) * 100}%`,
  };
}

/**
 * 将数值限制在 [min, max] 区间。
 * 供 wbToPercent / wbSizeToPercent 防止坐标越界。
 */
function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}
