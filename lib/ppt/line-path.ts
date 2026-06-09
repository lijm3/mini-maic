/**
 * Mini-MAIC — 线条 SVG path 生成
 * ↔ OpenMAIC lib/utils/element.ts getLineElementPath
 *
 * ## 职责
 *   将 PPTLineElement 的各类线段形态（直线、折线、二次/三次贝塞尔）
 *   转为 SVG `d` 属性字符串，供 PptElementView 渲染。
 *
 * ## 在流水线中的位置
 *   前端渲染层；post-process 已将坐标规范为相对 left/top 的局部值。
 */

import type { PPTLineElement } from './types';

/**
 * 仅统计 start/end/broken/broken2 的坐标范围。
 * broken2 折线分支需判断水平/垂直走向以生成正确 path。
 */
function getElementRange(element: PPTLineElement) {
  const xList: number[] = [element.start[0], element.end[0]];
  const yList: number[] = [element.start[1], element.end[1]];
  if (element.broken) {
    xList.push(element.broken[0]);
    yList.push(element.broken[1]);
  }
  if (element.broken2) {
    xList.push(element.broken2[0]);
    yList.push(element.broken2[1]);
  }
  return {
    minX: Math.min(...xList),
    maxX: Math.max(...xList),
    minY: Math.min(...yList),
    maxY: Math.max(...yList),
  };
}

/**
 * 根据 line 类型与控制点生成 SVG path 字符串。
 *
 * 优先级：broken → broken2 → curve → cubic → 直线；
 * broken2 按包围盒宽高比选择水平折线或垂直折线。
 */
export function getLineElementPath(element: PPTLineElement): string {
  const startArr = Array.isArray(element.start) ? element.start : [0, 0];
  const endArr = Array.isArray(element.end) ? element.end : [100, 100];
  const start = startArr.join(',');
  const end = endArr.join(',');

  if (element.broken) {
    return `M${start} L${element.broken.join(',')} L${end}`;
  }
  if (element.broken2) {
    const { minX, maxX, minY, maxY } = getElementRange(element);
    // 横向跨度更大时走「竖-横-竖」折线，否则走「横-竖-横」
    if (maxX - minX >= maxY - minY) {
      return `M${start} L${element.broken2[0]},${startArr[1]} L${element.broken2[0]},${endArr[1]} ${end}`;
    }
    return `M${start} L${startArr[0]},${element.broken2[1]} L${endArr[0]},${element.broken2[1]} ${end}`;
  }
  if (element.curve) {
    return `M${start} Q${element.curve.join(',')} ${end}`;
  }
  if (element.cubic) {
    const [c1, c2] = element.cubic;
    return `M${start} C${c1.join(',')} ${c2.join(',')} ${end}`;
  }
  return `M${start} L${end}`;
}
