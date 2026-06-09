/**
 * Mini-MAIC — 讲解脚本 elementId 校验与修正
 * ↔ OpenMAIC action 校验中对 spotlight 目标的检查
 *
 * ## 职责
 *   确保 script 中 spotlight/laser/play_video 的 params.elementId
 *   引用当前页真实存在的元素 id；非法 id 回退到首个 text 或任意首元素。
 *
 * ## 在流水线中的位置
 *   Stage2b generateSlideScript 在 parseSlideScript 或 default 脚本之后、
 *   返回 CourseSlide.script 之前调用。
 */

import type { OutputItem } from '@/lib/types';
import type { PPTElement } from './types';

/**
 * 校验并修正讲解脚本中的 elementId 引用。
 *
 * @param script - 待播放的 OutputItem 序列
 * @param elements - 当前页画布元素，提供合法 id 集合
 */
export function validateSlideScript(script: OutputItem[], elements: PPTElement[]): OutputItem[] {
  const ids = new Set(elements.map((e) => e.id));
  const fallback = elements.find((e) => e.type === 'text')?.id ?? elements[0]?.id;

  return script.map((item) => {
    if (item.type !== 'action') return item;
    if (item.name !== 'spotlight' && item.name !== 'laser' && item.name !== 'play_video') {
      return item;
    }

    const raw = item.params?.elementId;
    const eid = typeof raw === 'string' ? raw : '';
    if (eid && ids.has(eid)) return item;
    if (fallback && (item.name === 'spotlight' || item.name === 'laser' || item.name === 'play_video')) {
      return { ...item, params: { ...item.params, elementId: fallback } };
    }
    return item;
  });
}
