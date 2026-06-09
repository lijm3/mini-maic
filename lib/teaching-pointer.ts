/**
 * Mini-MAIC — 讲解指针与聚光灯元素解析
 * ↔ OpenMAIC 幻灯片讲解时的 spotlight 辅助逻辑（前端启发式）
 *
 * ## 职责
 *   从当前幻灯片提取可讲解元素 id（阅读顺序）；将口播文本切分为短段；
 *   将模型给出的 elementId 解析/模糊匹配为画布上真实元素 id。
 *
 * ## OpenMAIC 映射
 *   - getTeachableElementIds → 按 top/left 排序的可 spotlight 元素列表
 *   - splitSpeechChunks → 口播与聚光灯节奏对齐的句子切分
 *   - resolveSpotlightElementId → 模型 elementId 与 PPT 元素 id 的容错匹配
 *
 * ## 与 OpenMAIC 的差异
 *   仅支持 text/latex/shape 类型；模糊匹配为前缀与序号启发式，非完整 fuzzy search。
 */
import type { CourseSlide, PPTElement } from './ppt/types';

/** 参与自动点亮的元素类型（按阅读顺序） */
const TEACHABLE_TYPES = new Set(['text', 'latex', 'shape']);

/**
 * 从当前幻灯片提取可自动点亮的元素 id 列表。
 *
 * 过滤 text/latex/shape 类型，按 top 再 left 排序（从上到下、从左到右）。
 *
 * @param slide - 当前课程幻灯片；undefined 时返回空数组
 */
export function getTeachableElementIds(slide: CourseSlide | undefined): string[] {  if (!slide) return [];
  return [...slide.canvas.elements]
    .filter((e) => TEACHABLE_TYPES.has(e.type))
    .sort((a, b) => a.top - b.top || a.left - b.left)
    .map((e) => e.id);
}

/**
 * 将口播文本按中文句末标点与换行切分为短段。
 *
 * 用于将连续 speech 与逐元素 spotlight 节奏对齐；无切分点时整段返回。
 *
 * @param text - 智能体输出的口播纯文本
 */
export function splitSpeechChunks(text: string): string[] {  const trimmed = text.trim();
  if (!trimmed) return [];

  const parts: string[] = [];
  let buf = '';
  for (const ch of trimmed) {
    buf += ch;
    if (/[。！？；\n]/.test(ch)) {
      const seg = buf.trim();
      if (seg) parts.push(seg);
      buf = '';
    }
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts.length > 0 ? parts : [trimmed];
}

/**
 * 将模型请求的 elementId 解析为画布上存在的元素 id。
 *
 * 精确匹配失败时依次尝试：id 前缀匹配、同类型序号匹配、回退至首个元素。
 *
 * @param requested - 模型 spotlight/laser 参数中的 elementId
 * @param elements - 当前幻灯片 canvas 上的全部元素
 */
export function resolveSpotlightElementId(
  requested: string,
  elements: PPTElement[],
): string | null {
  const id = requested.trim();
  if (!id) return null;
  if (elements.some((e) => e.id === id)) return id;

  const lower = id.toLowerCase();
  const byPrefix = elements.find((e) => e.id.toLowerCase().startsWith(lower));
  if (byPrefix) return byPrefix.id;

  const numMatch = id.match(/(\d+)/);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    const sameType = elements.filter((e) => e.id.includes(id.split('_')[0] || ''));
    if (sameType[n - 1]) return sameType[n - 1].id;
  }

  return elements[0]?.id ?? null;
}
