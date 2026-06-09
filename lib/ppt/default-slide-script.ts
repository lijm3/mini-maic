/**
 * Mini-MAIC — 讲解脚本兜底生成
 * ↔ OpenMAIC generateDefaultSlideActions + spotlight 配对逻辑
 *
 * ## 职责
 *   当 Stage2b LLM 调用失败或输出过短时，按阅读顺序为 text/latex 元素
 *   生成 spotlight → 口播 的默认 script，保证课堂可播放。
 *
 * ## 在流水线中的位置
 *   Stage2b（generate-slide-actions）的最终 fallback；
 *   也在 elements 为空时直接返回，跳过后续 LLM 调用。
 */

import type { OutputItem } from '@/lib/types';
import type { PPTElement, SceneOutline } from './types';

/** 聚光灯讲解时优先聚焦的元素类型。 */
const FOCUS_TYPES = new Set(['text', 'latex']);

/**
 * 从单个元素提取可朗读的口播文本。
 * text 去 HTML 标签；latex 朗读公式字符串。
 */
function elementSpeech(el: PPTElement): string {
  if (el.type === 'text') {
    return el.content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  if (el.type === 'latex') return `公式 ${el.latex}`;
  return '';
}

/**
 * 按阅读顺序（top → left）为每页生成默认讲解脚本。
 *
 * @param outline - Stage1 单页大纲
 * @param elements - Stage2 规范化后的画布元素
 * @param slideIndex - 0-based 页码
 * @param totalSlides - 总页数，用于首尾页过渡语
 * @returns spotlight 与 text 交错的 OutputItem 数组
 */
export function generateDefaultSlideScript(
  outline: SceneOutline,
  elements: PPTElement[],
  slideIndex: number,
  totalSlides: number,
): OutputItem[] {
  const script: OutputItem[] = [];

  // 首/中/尾页使用不同开场白，对齐 OpenMAIC 课程连贯性约定
  if (slideIndex === 0) {
    script.push({
      type: 'text',
      content: `同学们好，今天我们来学习${outline.title}。`,
    });
  } else if (slideIndex === totalSlides - 1) {
    script.push({ type: 'text', content: `最后我们来看${outline.title}，并做个小结。` });
  } else {
    script.push({ type: 'text', content: `接下来，我们来看${outline.title}。` });
  }

  const focusEls = elements
    .filter((e) => FOCUS_TYPES.has(e.type))
    .sort((a, b) => a.top - b.top || a.left - b.left);

  for (const el of focusEls) {
    script.push({ type: 'action', name: 'spotlight', params: { elementId: el.id } });
    const speech = elementSpeech(el);
    if (speech) {
      script.push({
        type: 'text',
        content: speech.length > 100 ? `${speech.slice(0, 97)}…` : speech,
      });
    }
  }

  // 画布无 text/latex 时，用 Stage1 要点兜底口播
  if (outline.keyPoints.length > 0 && focusEls.length === 0) {
    script.push({
      type: 'text',
      content: outline.keyPoints.join('。') + '。',
    });
  }

  return script;
}
