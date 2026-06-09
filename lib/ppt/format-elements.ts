/**
 * Mini-MAIC — 画布元素列表 Prompt 格式化
 * ↔ OpenMAIC formatElementsForPrompt
 *
 * ## 职责
 *   将 PPTElement[] 转为 SLIDE_ACTIONS 模板可读的纯文本目录，
 *   供 LLM 生成 spotlight 时引用合法 elementId。
 *
 * ## 在流水线中的位置
 *   Stage2b generateSlideScript 构建 prompt 时调用；
 *   输出写入 SLIDE_ACTIONS user 模板的 `elements` 占位符。
 */

import type { PPTElement } from './types';

/**
 * 将画布元素格式化为带 id/位置/尺寸/摘要的列表字符串。
 *
 * text/latex 截断内容避免 prompt 过长；各类型附加一行类型特有字段。
 *
 * @param elements - Stage2 规范化后的画布元素
 */
export function formatElementsForPrompt(elements: PPTElement[]): string {
  return elements
    .map((el) => {
      const base = `- id: "${el.id}" | type: ${el.type} | position: (${el.left}, ${el.top}) | size: ${el.width}×${el.height}`;
      if (el.type === 'text') {
        const plain = el.content.replace(/<[^>]*>/g, '').trim().slice(0, 60);
        return `${base}\n  content: "${plain}${plain.length >= 60 ? '…' : ''}"`;
      }
      if (el.type === 'latex') {
        return `${base}\n  latex: "${el.latex.slice(0, 50)}"`;
      }
      if (el.type === 'shape') {
        return `${base}\n  fill: ${el.fill}`;
      }
      if (el.type === 'line') {
        return `${base}\n  stroke: ${el.width}px, start→end`;
      }
      if (el.type === 'image') {
        return `${base}\n  src: "${String(el.src).slice(0, 40)}"`;
      }
      if (el.type === 'chart') {
        return `${base}\n  chartType: ${el.chartType}, labels: [${el.data.labels.slice(0, 4).join(', ')}]`;
      }
      if (el.type === 'table') {
        return `${base}\n  rows: ${el.data.length}, cols: ${el.data[0]?.length ?? 0}`;
      }
      if (el.type === 'video') {
        return `${base}\n  src: "${String(el.src || el.mediaRef || '').slice(0, 40)}"`;
      }
      return base;
    })
    .join('\n');
}
