/**
 * Mini-MAIC — 响应式媒体查询 React Hook
 * ↔ OpenMAIC 前端布局断点检测（课堂 UI 移动端适配）
 *
 * ## 职责
 *   在客户端订阅 `window.matchMedia`，返回给定 CSS media query 是否匹配；
 *   用于 page.tsx 等组件在窄屏与桌面布局间分支渲染。
 *
 * ## OpenMAIC 映射
 *   通用前端工具，无后端对应；等价于各 React 项目中的 useMediaQuery 模式。
 *
 * ## 与 OpenMAIC 的差异
 *   本仓库仅此一处轻量实现，初始 matches 为 false（SSR 后 useEffect 同步）。
 */

'use client';

import { useEffect, useState } from 'react';

/**
 * 监听 CSS media query 匹配状态，并在窗口尺寸变化时自动更新。
 *
 * @param query - 标准 CSS media query 字符串，如 `(max-width: 768px)`
 * @returns 当前 query 是否匹配
 */
export function useMediaQuery(query: string): boolean {  const [matches, setMatches] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, [query]);

  return matches;
}
