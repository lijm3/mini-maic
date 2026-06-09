'use client';

/**
 * 激光笔叠层 — 对齐 OpenMAIC LaserOverlay（CSS 动画版，无 motion 依赖）
 */

import { useCallback, useLayoutEffect, useRef, useState } from 'react';

interface Props {
  elementId: string | null | undefined;
  color?: string;
}

export function LaserOverlay({ elementId, color = '#ff3b30' }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [center, setCenter] = useState<{ x: number; y: number } | null>(null);

  const measure = useCallback(() => {
    if (!elementId || !containerRef.current) {
      setCenter(null);
      return;
    }
    const target = document.getElementById(elementId);
    if (!target) {
      setCenter(null);
      return;
    }
    const containerRect = containerRef.current.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    if (containerRect.width === 0 || containerRect.height === 0) return;
    setCenter({
      x: ((targetRect.left + targetRect.width / 2 - containerRect.left) / containerRect.width) * 100,
      y: ((targetRect.top + targetRect.height / 2 - containerRect.top) / containerRect.height) * 100,
    });
  }, [elementId]);

  useLayoutEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  const active = !!elementId && !!center;

  return (
    <div ref={containerRef} className="laser-overlay" aria-hidden={!active}>
      {active && center && (
        <div
          className="laser-dot"
          style={{
            left: `${center.x}%`,
            top: `${center.y}%`,
            color,
            ['--laser-color' as string]: color,
          }}
        />
      )}
    </div>
  );
}
