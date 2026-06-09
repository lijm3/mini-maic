/**
 * Mini-MAIC — 课程大纲与当前页上下文格式化
 * ↔ OpenMAIC lib/generation/prompt-formatters 中的 slide 导航辅助
 *
 * ## 职责
 *   将 CourseSlide[] 转为 agent/orchestrator prompt 中的大纲段落、
 *   元素目录与用户可见摘要；提供翻页导航辅助函数。
 *
 * ## 在流水线中的位置
 *   课堂运行时（app/page.tsx / orchestrator）向导演与智能体注入
 *   当前页元素 id、是否有下一页等上下文；非生成流水线核心步骤。
 */

import type { CourseSlide } from './types';

/**
 * 将全部幻灯片标题与描述格式化为带「当前页」标记的大纲文本。
 *
 * @param slides - 已生成的课程幻灯片列表
 * @param currentIndex - 0-based 当前页索引
 */
export function formatSlidesOutline(slides: CourseSlide[], currentIndex: number): string {
  const lines = slides.map((s, i) => {
    const mark = i === currentIndex ? ' ← 当前页' : '';
    const ids = s.canvas.elements.map((e) => e.id).join(', ');
    return `${i + 1}. ${s.title}${mark}\n   ${s.description}\n   元素 id（spotlight 用）: ${ids || '(无)'}`;
  });
  return `共 ${slides.length} 页（当前第 ${currentIndex + 1} 页）:\n${lines.join('\n')}`;
}

/** 返回当前页所有元素 id，供 spotlight 参数校验。 */
export function currentSlideElementIds(slides: CourseSlide[], currentIndex: number): string[] {
  return slides[currentIndex]?.canvas.elements.map((e) => e.id) ?? [];
}

/** 是否还有下一页可翻。 */
export function hasNextSlide(slides: CourseSlide[], currentIndex: number): boolean {
  return currentIndex < slides.length - 1;
}

/** 有下一页则返回 currentIndex+1，否则停在当前页。 */
export function nextSlideIndex(slides: CourseSlide[], currentIndex: number): number {
  return hasNextSlide(slides, currentIndex) ? currentIndex + 1 : currentIndex;
}

/**
 * 将单页元素压缩为简短目录（id + 类型 + 内容摘要）。
 * 用于向 LLM 展示当前页可 spotlight 的目标。
 */
export function formatElementCatalog(slide: CourseSlide | undefined): string {
  if (!slide) return '(无幻灯片)';
  if (slide.canvas.elements.length === 0) return '(当前页无元素)';
  return slide.canvas.elements
    .map((el) => {
      if (el.type === 'text') {
        const plain = el.content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        return `- ${el.id} [text] ${plain.slice(0, 50)}`;
      }
      if (el.type === 'latex') return `- ${el.id} [latex] ${el.latex.slice(0, 50)}`;
      if (el.type === 'shape') return `- ${el.id} [shape]`;
      if (el.type === 'line') return `- ${el.id} [line]`;
      return `- ${(el as { id: string }).id}`;
    })
    .join('\n');
}

/**
 * 生成面向用户的单页内容摘要：优先取前 4 个 text 块纯文本，否则用 description。
 */
export function slideSummaryForUser(slide: CourseSlide | undefined): string {
  if (!slide) return '';
  const els = slide.canvas.elements
    .filter((e): e is Extract<typeof e, { type: 'text' }> => e.type === 'text')
    .map((e) => e.content.replace(/<[^>]+>/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 4);
  return els.length ? els.join('；') : slide.description;
}
