'use client';

/**
 * PPT 画布 — 对齐 OpenMAIC ScreenCanvas + Base*Element 像素定位 + scale 适配
 */

import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { CSSProperties } from 'react';
import type { CourseSlide, PPTElement, PPTLineElement, SlideBackground } from '@/lib/ppt/types';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from '@/lib/ppt/types';
import { getLineBounds } from '@/lib/ppt/line-bounds';
import { PptElementView } from './PptElementView';
import { SpotlightOverlay } from './SpotlightOverlay';
import { LaserOverlay } from './LaserOverlay';

interface Props {
  slide: CourseSlide;
  spotlightElementId?: string | null;
  laserElementId?: string | null;
  laserColor?: string;
  dimOpacity?: number;
}

function lineBox(el: PPTLineElement): { left: number; top: number; width: number; height: number } {
  const bounds = getLineBounds(el);
  const pad = Math.max(el.width * 2, 12);
  return {
    left: el.left + bounds.minX - pad,
    top: el.top + bounds.minY - pad,
    width: Math.max(bounds.maxX - bounds.minX + pad * 2, 24),
    height: Math.max(bounds.maxY - bounds.minY + pad * 2, 24),
  };
}

function elementStyle(el: PPTElement, zIndex: number): CSSProperties {
  const style: CSSProperties = {
    position: 'absolute',
    zIndex,
    transform: el.rotate ? `rotate(${el.rotate}deg)` : undefined,
  };
  if (el.type === 'line') {
    const box = lineBox(el);
    style.left = box.left;
    style.top = box.top;
    style.width = box.width;
    style.height = box.height;
    style.overflow = 'visible';
    return style;
  }
  style.left = el.left;
  style.top = el.top;
  style.width = el.width;
  style.height = el.height;
  return style;
}

function backgroundStyle(bg?: SlideBackground): CSSProperties {
  if (!bg || bg.type === 'solid') return { background: bg?.color ?? '#ffffff' };
  if (bg.gradient?.colors?.length) {
    const stops = bg.gradient.colors.map((c) => `${c.color} ${c.pos * 100}%`).join(', ');
    return {
      background:
        bg.gradient.type === 'radial'
          ? `radial-gradient(circle, ${stops})`
          : `linear-gradient(${bg.gradient.rotate ?? 0}deg, ${stops})`,
    };
  }
  return { background: '#ffffff' };
}

function useCanvasScale(containerRef: RefObject<HTMLDivElement | null>) {
  const [layout, setLayout] = useState({ scale: 1, left: 0, top: 0 });

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w <= 0 || h <= 0) return;
      const scale = Math.min(w / CANVAS_WIDTH, h / CANVAS_HEIGHT);
      setLayout({ scale, left: (w - CANVAS_WIDTH * scale) / 2, top: (h - CANVAS_HEIGHT * scale) / 2 });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [containerRef]);

  return layout;
}

export function PptScreenCanvas({
  slide,
  spotlightElementId,
  laserElementId,
  laserColor,
  dimOpacity = 0.62,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { scale, left, top } = useCanvasScale(containerRef);
  const elements = slide.canvas.elements;

  return (
    <div
      className={`slide ppt-slide${spotlightElementId ? ' spotlighting' : ''}`}
      ref={containerRef}
      style={
        spotlightElementId
          ? ({ '--dim': dimOpacity } as CSSProperties)
          : undefined
      }
    >
      <div
        className="ppt-scaler"
        style={{ left, top, width: CANVAS_WIDTH * scale, height: CANVAS_HEIGHT * scale }}
      >
        <div
          className="ppt-canvas"
          style={{
            width: CANVAS_WIDTH,
            height: CANVAS_HEIGHT,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            ...backgroundStyle(slide.canvas.background),
          }}
        >
          {elements.map((el, i) => (
            <div
              key={el.id}
              id={el.id}
              className={`slide-element ppt-element ppt-el-${el.type}${spotlightElementId === el.id ? ' focused' : ''}`}
              style={elementStyle(el, i + 1)}
            >
              <PptElementView element={el} />
            </div>
          ))}
          <SpotlightOverlay elementId={spotlightElementId} dimness={dimOpacity} />
          <LaserOverlay elementId={laserElementId} color={laserColor} />
        </div>
      </div>
    </div>
  );
}
