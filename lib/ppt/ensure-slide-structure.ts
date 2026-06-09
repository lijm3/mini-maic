/**
 * Mini-MAIC — 幻灯片版面结构兜底
 * ↔ OpenMAIC scene-generator 中的结构修复启发式
 *
 * ## 职责
 *   在 Stage2 元素规范化之后，修补常见 LLM 版面缺陷：
 *   左栏无正文、标题下方缺装饰下划线。
 *
 * ## 在流水线中的位置
 *   generate-slide-content 中，位于 normalizeSlideElements 之后、
 *   generateSlideScript 之前；仅修改 elements，不涉及 script。
 */

import { heightForTextElement } from './height-table';
import type { PPTElement, SceneOutline } from './types';

/** 从 HTML 文本块提取纯文本，用于标题检测。 */
function plainText(html: string): string {
  return html.replace(/<[^>]+>/g, '').trim();
}

/**
 * 检测左栏（x ∈ [50, 500)）是否已有足够长的正文 text。
 * 用于判断是否需要 injectLeftBullets。
 */
function hasLeftColumnText(elements: PPTElement[]): boolean {
  return elements.some(
    (e) =>
      e.type === 'text' &&
      e.left >= 50 &&
      e.left < 500 &&
      e.content.replace(/<[^>]+>/g, '').trim().length > 8,
  );
}

/**
 * 检测标题区（top < 130）下方是否已有细高 shape 作为下划线。
 */
function hasTitleUnderline(elements: PPTElement[]): boolean {
  const title = elements.find(
    (e) => e.type === 'text' && e.top < 130 && plainText(e.content).length > 2,
  );
  if (!title) return true;
  const underlineY = title.top + title.height + 4;
  return elements.some(
    (e) =>
      e.type === 'shape' &&
      e.height <= 6 &&
      e.top >= underlineY - 4 &&
      e.top <= underlineY + 16 &&
      e.left >= title.left - 10,
  );
}

/**
 * 左栏无文字时，用 Stage1 keyPoints 生成 bullet 列表 text 元素。
 *
 * @param elements - 当前画布元素
 * @param outline - Stage1 大纲，提供 keyPoints
 */
export function injectLeftBullets(elements: PPTElement[], outline: SceneOutline): PPTElement[] {
  if (hasLeftColumnText(elements) || outline.keyPoints.length === 0) return elements;

  const content = outline.keyPoints
    .map((kp) => `<p style="font-size:18px;">• ${kp}</p>`)
    .join('');
  const width = 390;
  const top = 170;
  const height = heightForTextElement(content, width);

  // 若有左栏浅蓝背景 shape，bullet 内缩对齐背景区域
  const leftBg = elements.find(
    (e) => e.type === 'shape' && e.left >= 50 && e.left < 500 && e.fill.toLowerCase() === '#e8f4fc',
  );

  const bulletEl: PPTElement = {
    id: `text_left_body_${Date.now()}`,
    type: 'text',
    left: leftBg ? leftBg.left + 20 : 80,
    top,
    width: leftBg ? leftBg.width - 40 : width,
    height,
    content,
    defaultFontName: 'Microsoft YaHei',
    defaultColor: '#333333',
    rotate: 0,
  };

  return [...elements, bulletEl];
}

/**
 * 标题下方缺装饰线时，补一条蓝色细矩形 shape。
 */
export function injectTitleUnderline(elements: PPTElement[]): PPTElement[] {
  if (hasTitleUnderline(elements)) return elements;

  const title = elements.find(
    (e) => e.type === 'text' && e.top < 130 && plainText(e.content).length > 2,
  );
  if (!title) return elements;

  const underline: PPTElement = {
    id: `shape_title_ul_${Date.now()}`,
    type: 'shape',
    left: title.left + 10,
    top: title.top + title.height + 10,
    width: Math.min(400, title.width - 20),
    height: 3,
    path: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
    viewBox: [1, 1],
    fill: '#5b9bd5',
    fixedRatio: false,
    rotate: 0,
  };

  return [underline, ...elements];
}

/**
 * 组合入口：先补标题下划线，再补左栏 bullets。
 */
export function ensureSlideStructure(
  elements: PPTElement[],
  outline: SceneOutline,
): PPTElement[] {
  return injectLeftBullets(injectTitleUnderline(elements), outline);
}
