/**
 * Mini-MAIC — 线条元素轴对齐包围盒
 * ↔ OpenMAIC getElementRange (line 分支)
 *
 * ## 职责
 *   汇总 line 元素所有控制点（start/end/broken/curve/cubic）的 min/max 坐标，
 *   供聚光灯、命中检测与布局计算使用。
 *
 * ## 在流水线中的位置
 *   前端 PptElementView / SpotlightOverlay 渲染与交互层；
 *   与 line-path.ts 互补（path 负责 SVG d 属性，本模块负责几何范围）。
 */

import type { PPTLineElement } from './types';

/**
 * 计算线条在画布坐标系下的轴对齐包围盒（AABB）。
 *
 * 所有控制点均叠加 el.left/top 之前为局部坐标；调用方需自行加上元素偏移。
 *
 * @param el - 已规范化的 PPTLineElement
 */
export function getLineBounds(el: PPTLineElement): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const xs = [el.start[0], el.end[0]];
  const ys = [el.start[1], el.end[1]];
  if (el.broken) {
    xs.push(el.broken[0]);
    ys.push(el.broken[1]);
  }
  if (el.broken2) {
    xs.push(el.broken2[0]);
    ys.push(el.broken2[1]);
  }
  if (el.curve) {
    xs.push(el.curve[0]);
    ys.push(el.curve[1]);
  }
  if (el.cubic) {
    for (const [x, y] of el.cubic) {
      xs.push(x);
      ys.push(y);
    }
  }
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}
