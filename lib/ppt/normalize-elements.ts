/**
 * Mini-MAIC — 画布元素规范化与版面修正
 * ↔ OpenMAIC scene-generator 元素后处理（无运行时重排，仅安全修正）
 *
 * ## 职责
 *   过滤噪声元素、修正 text 高度、收缩背景色块、钳制越界坐标、
 *   按图层顺序排序，使 LLM 输出适合 1000×562.5 画布渲染。
 *
 * ## 在流水线中的位置
 *   generate-slide-content 中，位于 assignElementIds 之后、ensureSlideStructure 之前。
 */

import { CANVAS_HEIGHT, CANVAS_WIDTH, type PPTElement } from './types';
import { heightForTextElement } from './height-table';

/** 画布四边安全边距（px）。 */
const MARGIN = 50;
const SAFE_BOTTOM = CANVAS_HEIGHT - MARGIN;
const SAFE_RIGHT = CANVAS_WIDTH - MARGIN;

/** 常见左栏/强调区浅色系背景 fill，用于 fitBackgroundShapes 识别。 */
const BG_FILLS = new Set(['#e8f4fc', '#fff7ed', '#e8f4fd', '#fef3c7', '#f0fdf4']);

/**
 * 过滤 LLM 偶发生成的「第 N/M 页」页码噪声 text。
 */
function isPaginationNoise(el: PPTElement): boolean {
  if (el.type !== 'text') return false;
  return /第\s*\d+\s*\/\s*\d+\s*页/.test(el.content);
}

/**
 * 计算 line 元素在画布上的最底边 y 坐标（top + 局部最大 y）。
 */
function lineBottom(el: Extract<PPTElement, { type: 'line' }>): number {
  const ys = [el.start[1], el.end[1], el.broken?.[1], el.broken2?.[1], el.curve?.[1]].filter(
    (y) => y !== undefined,
  ) as number[];
  return el.top + Math.max(...ys, 0);
}

/** 返回元素包围盒底边 y，line 用控制点最大值。 */
function elementBottom(el: PPTElement): number {
  if (el.type === 'line') return lineBottom(el);
  return el.top + el.height;
}

/**
 * 识别公式区里画「→」的短装饰乱线。
 * 保留示意图中较多 line 或较长连接线，避免误删三角形边。
 */
function isDecorativeConnectorLine(el: PPTElement, elements: PPTElement[]): boolean {
  if (el.type !== 'line') return false;
  const lineCount = elements.filter((e) => e.type === 'line').length;
  if (lineCount >= 3) return false;

  const dx = Math.abs(el.start[0] - el.end[0]);
  const dy = Math.abs(el.start[1] - el.end[1]);
  if (Math.min(dx, dy) > 8) return false;
  const span = Math.max(dx, dy);
  if (span < 12 || span > 280) return false;
  if (span >= 80) return false;
  if (el.top < 110) return false;

  const hasRelationText = elements.some(
    (e) =>
      e.type === 'text' &&
      /→|->|⇒|斜边|直角边|数量关系|勾、股/.test(e.content.replace(/<[^>]+>/g, '')),
  );
  return hasRelationText;
}

/** 移除装饰性短连接线。 */
function filterStrayLines(elements: PPTElement[]): PPTElement[] {
  return elements.filter((e) => !isDecorativeConnectorLine(e, elements));
}

/**
 * 按图层类型排序：shape(底) → image/chart/table → line → video → latex → text(顶)。
 * 同层按 top 升序。
 */
function sortByLayer(elements: PPTElement[]): PPTElement[] {
  const order: Record<string, number> = {
    shape: 0,
    image: 1,
    chart: 2,
    table: 3,
    line: 4,
    video: 5,
    latex: 6,
    text: 7,
  };
  return [...elements].sort((a, b) => {
    const oa = order[a.type] ?? 8;
    const ob = order[b.type] ?? 8;
    return oa - ob || a.top - b.top;
  });
}

/** 用查表高度抬升 text 的 height，避免内容溢出。 */
function normalizeTextHeights(elements: PPTElement[]): PPTElement[] {
  return elements.map((el) => {
    if (el.type !== 'text') return el;
    const h = heightForTextElement(el.content, el.width);
    return { ...el, height: Math.max(h, el.height) };
  });
}

/**
 * 背景色块高度随内部内容底边收缩，避免大块空白挤占版面。
 * 高度钳制在 [160, 340] 区间。
 */
function fitBackgroundShapes(elements: PPTElement[]): PPTElement[] {
  return elements.map((el) => {
    if (el.type !== 'shape' || !BG_FILLS.has(el.fill.toLowerCase())) return el;

    const children = elements.filter(
      (child) =>
        child !== el &&
        child.type !== 'shape' &&
        child.left + (child.type === 'line' ? 0 : child.width) > el.left + 10 &&
        child.left < el.left + el.width - 10 &&
        child.top >= el.top - 5,
    );
    if (children.length === 0) return el;

    const contentBottom = Math.max(...children.map(elementBottom));
    const fitted = contentBottom - el.top + 24;
    return { ...el, height: Math.min(340, Math.max(160, fitted)) };
  });
}

/**
 * 将元素钳制在安全区内；text 保证不低于查表最小高度。
 * line 元素不做位移（坐标系为局部点集）。
 */
function clampElement(el: PPTElement): PPTElement {
  if (el.type === 'line') return el;

  let { left, top, width, height } = el;
  const minH = el.type === 'text' ? heightForTextElement(el.content, el.width) : height;

  width = Math.min(width, SAFE_RIGHT - MARGIN);
  left = Math.max(MARGIN, Math.min(left, SAFE_RIGHT - width));
  height = Math.max(height, minH);
  top = Math.max(MARGIN, top);

  if (top + height > SAFE_BOTTOM) {
    const overflow = top + height - SAFE_BOTTOM;
    // 优先上移；空间不足则压缩高度但不低于 minH
    if (top - overflow >= MARGIN) {
      top -= overflow;
    } else {
      top = MARGIN;
      height = Math.max(minH, SAFE_BOTTOM - top);
    }
  }

  return { ...el, left, top, width, height };
}

/**
 * 画布元素规范化主管道：过滤 → 高度修正 → 背景收缩 → 文字居中 → 钳制 → 排序。
 */
function centerTextInBackgrounds(elements: PPTElement[]): PPTElement[] {
  const backgrounds = elements.filter(
    (e) => e.type === 'shape' && BG_FILLS.has(e.fill.toLowerCase()),
  );
  if (backgrounds.length === 0) return elements;

  return elements.map((el) => {
    if (el.type !== 'text') return el;
    const bg = backgrounds.find(
      (s) =>
        el.left >= s.left + 8 &&
        el.left + el.width <= s.left + s.width - 8 &&
        el.top >= s.top + 8 &&
        el.top + el.height <= s.top + s.height + 8,
    );
    if (!bg) return el;
    const gap = bg.height - el.height;
    if (gap < 32) return el;
    return { ...el, top: bg.top + Math.round(gap / 2) };
  });
}

export function normalizeSlideElements(elements: PPTElement[]): PPTElement[] {
  const cleaned = filterStrayLines(elements.filter((e) => !isPaginationNoise(e)));
  const fitted = fitBackgroundShapes(normalizeTextHeights(cleaned));
  return sortByLayer(centerTextInBackgrounds(fitted).map(clampElement));
}
