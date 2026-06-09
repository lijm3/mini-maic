'use client';

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PPTElement, PPTLineElement } from '@/lib/ppt/types';
import { getLineElementPath } from '@/lib/ppt/line-path';
import { getLineBounds } from '@/lib/ppt/line-bounds';
import { LinePointMarker } from './LinePointMarker';

interface Props {
  element: PPTElement;
}

/** ↔ OpenMAIC BaseTextElement */
function PptText({ element }: { element: Extract<PPTElement, { type: 'text' }> }) {
  return (
    <div
      className="ppt-text-inner"
      style={{ color: element.defaultColor, fontFamily: element.defaultFontName || undefined }}
      dangerouslySetInnerHTML={{ __html: element.content }}
    />
  );
}

function shapeViewBox(element: Extract<PPTElement, { type: 'shape' }>): [number, number] {
  const vb = element.viewBox as [number, number] | string;
  if (Array.isArray(vb)) return [vb[0] || element.width, vb[1] || element.height];
  if (typeof vb === 'string') {
    const parts = vb.split(/\s+/).map(Number).filter((n) => !Number.isNaN(n));
    if (parts.length >= 4) return [parts[2], parts[3]];
    if (parts.length >= 2) return [parts[0], parts[1]];
  }
  return [element.width, element.height];
}

/** ↔ OpenMAIC BaseShapeElement */
function PptShape({ element }: { element: Extract<PPTElement, { type: 'shape' }> }) {
  const [vw, vh] = shapeViewBox(element);
  const outline = element.outline;
  const strokeWidth = outline?.width && outline.width > 0 ? outline.width : 0;
  return (
    <svg width="100%" height="100%" overflow="visible" className="ppt-shape-svg">
      <g transform={`scale(${element.width / vw}, ${element.height / vh})`}>
        <path
          d={element.path}
          fill={element.fill}
          stroke={strokeWidth ? outline?.color ?? '#d14424' : undefined}
          strokeWidth={strokeWidth || undefined}
        />
      </g>
    </svg>
  );
}

/** ↔ OpenMAIC BaseLineElement */
function PptLine({ element }: { element: PPTLineElement }) {
  const bounds = useMemo(() => getLineBounds(element), [element]);
  const pad = Math.max(element.width * 2, 12);
  const svgW = useMemo(
    () => Math.max(bounds.maxX - bounds.minX + pad * 2, 24),
    [bounds, pad],
  );
  const svgH = useMemo(
    () => Math.max(bounds.maxY - bounds.minY + pad * 2, 24),
    [bounds, pad],
  );
  const offsetX = pad - bounds.minX;
  const offsetY = pad - bounds.minY;

  const lineDashArray = useMemo(() => {
    const size = element.width;
    if (element.style === 'dashed') {
      return size <= 8 ? `${size * 5} ${size * 2.5}` : `${size * 5} ${size * 1.5}`;
    }
    if (element.style === 'dotted') {
      return size <= 8 ? `${size * 1.8} ${size * 1.6}` : `${size * 1.5} ${size * 1.2}`;
    }
    return undefined;
  }, [element.width, element.style]);

  const path = useMemo(() => getLineElementPath(element), [element]);
  const [p0, p1] = element.points;

  return (
    <svg width={svgW} height={svgH} overflow="visible" className="ppt-line-svg">
      <defs>
        {p0 && (
          <LinePointMarker
            id={element.id}
            position="start"
            type={p0 as 'arrow' | 'dot'}
            color={element.color}
            baseSize={element.width}
          />
        )}
        {p1 && (
          <LinePointMarker
            id={element.id}
            position="end"
            type={p1 as 'arrow' | 'dot'}
            color={element.color}
            baseSize={element.width}
          />
        )}
      </defs>
      <g transform={`translate(${offsetX}, ${offsetY})`}>
        <path
          d={path}
          stroke={element.color}
          strokeWidth={element.width}
          strokeDasharray={lineDashArray}
          fill="none"
          markerStart={p0 ? `url(#${element.id}-${p0}-start)` : undefined}
          markerEnd={p1 ? `url(#${element.id}-${p1}-end)` : undefined}
        />
      </g>
    </svg>
  );
}

const ALIGN_ORIGIN = {
  left: 'left center',
  center: 'center center',
  right: 'right center',
} as const;

/** ↔ OpenMAIC BaseLatexElement KatexContent */
function PptLatex({ element }: { element: Extract<PPTElement, { type: 'latex' }> }) {
  const innerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const align = element.align ?? 'center';

  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const nw = el.scrollWidth;
    const nh = el.scrollHeight;
    if (nw > 0 && nh > 0) {
      setScale(Math.min(element.width / nw, element.height / nh));
    }
  }, [element.html, element.latex, element.width, element.height]);

  const html = element.html ?? element.latex;
  const justify =
    align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';

  return (
    <div className="ppt-latex-box" style={{ justifyContent: justify }}>
      <div
        ref={innerRef}
        className="ppt-latex-inner"
        style={{
          transform: `scale(${scale})`,
          transformOrigin: ALIGN_ORIGIN[align],
          color: element.color,
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}

function PptImage({ element }: { element: Extract<PPTElement, { type: 'image' }> }) {
  if (!element.src) {
    return <div className="ppt-image-placeholder">图片</div>;
  }
  return (
    <img
      className="ppt-image"
      src={element.src}
      alt=""
      style={{ width: '100%', height: '100%', objectFit: 'contain' }}
    />
  );
}

function PptChart({ element }: { element: Extract<PPTElement, { type: 'chart' }> }) {
  const { labels, legends, series } = element.data;
  const colors = element.themeColors.length ? element.themeColors : ['#5b9bd5', '#ed7d31', '#a5a5a5'];
  const type = element.chartType;

  if (type === 'line' || type === 'area') {
    const values = series[0] ?? [];
    const max = Math.max(...values, 1);
    const points = values
      .map((v, i) => {
        const x = labels.length <= 1 ? 50 : (i / (labels.length - 1)) * 100;
        const y = 100 - (v / max) * 88;
        return `${x},${y}`;
      })
      .join(' ');
    return (
      <div className="ppt-chart ppt-chart-line">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="ppt-chart-line-svg">
          {type === 'area' && (
            <polygon
              points={`0,100 ${points} 100,100`}
              fill={colors[0]}
              fillOpacity={0.2}
            />
          )}
          <polyline points={points} fill="none" stroke={colors[0]} strokeWidth={2} vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="ppt-chart-labels">
          {labels.map((label) => (
            <span key={label} className="ppt-chart-label">{label}</span>
          ))}
        </div>
      </div>
    );
  }

  if (type === 'pie' || type === 'ring') {
    const values = series[0] ?? [];
    const total = values.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;
    const stops = values.map((v, i) => {
      const start = (acc / total) * 100;
      acc += v;
      const end = (acc / total) * 100;
      return `${colors[i % colors.length]} ${start}% ${end}%`;
    });
    return (
      <div className="ppt-chart ppt-chart-pie">
        <div
          className={type === 'ring' ? 'ppt-chart-pie-ring' : 'ppt-chart-pie-disc'}
          style={{ background: `conic-gradient(${stops.join(', ')})` }}
        />
        <div className="ppt-chart-legend">
          {labels.map((label, i) => (
            <span key={label + i}>
              <i style={{ background: colors[i % colors.length] }} /> {label}
            </span>
          ))}
        </div>
      </div>
    );
  }

  const vertical = type === 'column' || type === 'bar';
  const max = Math.max(...series.flat(), 1);
  return (
    <div className={`ppt-chart${vertical ? '' : ' ppt-chart-horizontal'}`}>
      <div className={vertical ? 'ppt-chart-bars' : 'ppt-chart-bars ppt-chart-bars-row'}>
        {labels.map((label, i) => (
          <div key={label + i} className="ppt-chart-bar-wrap">
            <div className="ppt-chart-bar-group">
              {series.map((row, si) => (
                <div
                  key={legends[si] ?? si}
                  className="ppt-chart-bar"
                  style={{
                    [vertical ? 'height' : 'width']: `${((row[i] ?? 0) / max) * 100}%`,
                    background: colors[si % colors.length],
                  }}
                  title={`${legends[si] ?? ''}: ${row[i] ?? 0}`}
                />
              ))}
            </div>
            <span className="ppt-chart-label">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PptTable({ element }: { element: Extract<PPTElement, { type: 'table' }> }) {
  const colWidths = element.colWidths?.length
    ? element.colWidths
    : element.data[0]?.map(() => 1 / Math.max(element.data[0].length, 1)) ?? [1];
  const widthSum = colWidths.reduce((a, b) => a + b, 0) || 1;

  return (
    <table
      className="ppt-table"
      style={{
        borderColor: element.outline?.color ?? '#cbd5e1',
        borderWidth: element.outline?.width ?? 1,
      }}
    >
      <colgroup>
        {colWidths.map((w, i) => (
          <col key={i} style={{ width: `${(w / widthSum) * 100}%` }} />
        ))}
      </colgroup>
      <tbody>
        {element.data.map((row, ri) => (
          <tr key={ri} style={{ minHeight: element.cellMinHeight }}>
            {row.map((cell) => {
              const st = cell.style;
              return (
                <td
                  key={cell.id}
                  colSpan={cell.colspan}
                  rowSpan={cell.rowspan}
                  style={{
                    fontSize: st?.fontsize ? `${st.fontsize}px` : undefined,
                    textAlign: st?.align ?? (ri === 0 ? 'center' : 'left'),
                    background: st?.backcolor ?? (ri === 0 && element.theme?.color ? element.theme.color : undefined),
                    color: st?.color ?? (ri === 0 && element.theme?.color ? '#fff' : undefined),
                    fontWeight: st?.bold || ri === 0 ? 600 : undefined,
                  }}
                >
                  {cell.text}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PptVideo({ element }: { element: Extract<PPTElement, { type: 'video' }> }) {
  if (!element.src) {
    return <div className="ppt-video-placeholder">视频</div>;
  }
  return (
    <video
      className="ppt-video"
      src={element.src}
      controls={false}
      playsInline
      style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#000' }}
    />
  );
}

export function PptElementView({ element }: Props) {
  switch (element.type) {
    case 'text':
      return <PptText element={element} />;
    case 'shape':
      return <PptShape element={element} />;
    case 'line':
      return <PptLine element={element} />;
    case 'latex':
      return <PptLatex element={element} />;
    case 'image':
      return <PptImage element={element} />;
    case 'chart':
      return <PptChart element={element} />;
    case 'table':
      return <PptTable element={element} />;
    case 'video':
      return <PptVideo element={element} />;
    default:
      return null;
  }
}
