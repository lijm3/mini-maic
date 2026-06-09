'use client';

/**
 * 聚光灯遮罩 — 对齐 OpenMAIC SpotlightOverlay（DOM 测量 + SVG 挖洞）
 */

import { useCallback, useLayoutEffect, useRef, useState } from 'react';

interface SpotlightRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Props {
  elementId: string | null | undefined;
  dimness?: number;
}

export function SpotlightOverlay({ elementId, dimness = 0.62 }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<SpotlightRect | null>(null);

  const measure = useCallback(() => {
    if (!elementId || !containerRef.current) {
      setRect(null);
      return;
    }

    const target = document.getElementById(elementId);
    if (!target) {
      setRect(null);
      return;
    }

    const containerRect = containerRef.current.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    if (containerRect.width === 0 || containerRect.height === 0) return;

    setRect({
      x: ((targetRect.left - containerRect.left) / containerRect.width) * 100,
      y: ((targetRect.top - containerRect.top) / containerRect.height) * 100,
      w: (targetRect.width / containerRect.width) * 100,
      h: (targetRect.height / containerRect.height) * 100,
    });
  }, [elementId]);

  useLayoutEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);

  const active = !!elementId && !!rect;

  return (
    <div ref={containerRef} className="spotlight-overlay" aria-hidden={!active}>
      {active && rect && (
        <svg
          width="100%"
          height="100%"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="spotlight-overlay-svg"
        >
          <defs>
            <mask id={`spotlight-mask-${elementId}`}>
              <rect x="0" y="0" width="100" height="100" fill="white" />
              <rect
                x={Math.max(0, rect.x - 0.6)}
                y={Math.max(0, rect.y - 0.8)}
                width={Math.min(100, rect.w + 1.2)}
                height={Math.min(100, rect.h + 1.6)}
                rx="0.8"
                fill="black"
              />
            </mask>
          </defs>
          <rect
            width="100"
            height="100"
            fill={`rgba(0,0,0,${dimness})`}
            mask={`url(#spotlight-mask-${elementId})`}
          />
          <rect
            x={Math.max(0, rect.x - 0.4)}
            y={Math.max(0, rect.y - 0.6)}
            width={Math.min(100, rect.w + 0.8)}
            height={Math.min(100, rect.h + 1.2)}
            rx="0.6"
            fill="none"
            stroke="rgba(124,58,237,0.95)"
            strokeWidth="0.35"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
    </div>
  );
}
