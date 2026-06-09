/**
 * Mini-MAIC — Stage2 LLM 元素后处理
 * ↔ OpenMAIC scene-generator.ts fixElementDefaults / processLatexElements / assignIds
 *
 * ## 职责
 *   将 GeneratedSlideData.elements 从松散 Record 转为可渲染结构：
 *   补默认值、line 坐标归一化、KaTeX 预渲染、分配 id、规范化背景。
 *
 * ## 在流水线中的位置
 *   generate-slide-content 中，parseJsonResponse 之后、normalizeSlideElements 之前。
 */

import katex from 'katex';
import { DEFAULT_SLIDE_THEME } from './theme';
import type { GeneratedSlideData, PPTElement, SlideBackground } from './types';

/** LLM 原始元素项类型别名。 */
type RawEl = GeneratedSlideData['elements'][number];

/**
 * 若坐标值 ≥ origin-2，视为绝对坐标并减去 origin 转为相对值。
 */
function toRelativeCoord(value: number, origin: number): number {
  return value >= origin - 2 ? value - origin : value;
}

/**
 * 将 line 的 start/end 及折线控制点从绝对坐标转为相对 left/top 的局部坐标。
 * 启发式：起点 x/y 均接近 left/top 且数值较大时判定为绝对坐标。
 */
function normalizeLineCoords(el: RawEl): RawEl {
  const line = { ...el } as Record<string, unknown>;
  const left = Number(el.left) || 0;
  const top = Number(el.top) || 0;

  let start = Array.isArray(line.start) ? (line.start as [number, number]) : [0, 0];
  let end = Array.isArray(line.end) ? (line.end as [number, number]) : [200, 0];

  const looksAbsolute =
    start[0] >= left - 2 && start[1] >= top - 2 && (start[0] > 30 || start[1] > 30);
  if (looksAbsolute) {
    start = [toRelativeCoord(start[0], left), toRelativeCoord(start[1], top)];
    end = [toRelativeCoord(end[0], left), toRelativeCoord(end[1], top)];
  }

  line.start = start;
  line.end = end;

  if (Array.isArray(line.broken)) {
    const b = line.broken as [number, number];
    line.broken = looksAbsolute ? [toRelativeCoord(b[0], left), toRelativeCoord(b[1], top)] : b;
  }
  if (Array.isArray(line.broken2)) {
    const b = line.broken2 as [number, number];
    line.broken2 = looksAbsolute ? [toRelativeCoord(b[0], left), toRelativeCoord(b[1], top)] : b;
  }
  if (Array.isArray(line.curve)) {
    const c = line.curve as [number, number];
    line.curve = looksAbsolute ? [toRelativeCoord(c[0], left), toRelativeCoord(c[1], top)] : c;
  }
  if (Array.isArray(line.cubic)) {
    const cubic = line.cubic as [[number, number], [number, number]];
    line.cubic = looksAbsolute
      ? cubic.map(([x, y]) => [toRelativeCoord(x, left), toRelativeCoord(y, top)])
      : cubic;
  }

  return line as RawEl;
}

/** post-process 保留的元素类型白名单。 */
const SUPPORTED_TYPES = new Set([
  'text',
  'shape',
  'line',
  'latex',
  'image',
  'chart',
  'table',
  'video',
]);

/** ↔ OpenMAIC isImageIdReference */
function isImageIdReference(value: string): boolean {
  if (!value) return false;
  if (value.startsWith('data:')) return false;
  if (value.startsWith('http://') || value.startsWith('https://')) return false;
  if (value.startsWith('/')) return false;
  return /^img_\d+$/i.test(value);
}

/** ↔ OpenMAIC isGeneratedImageId — AI 生图/生视频占位符，保留给前端 skeleton */
function isGeneratedMediaId(value: string): boolean {
  if (!value) return false;
  return /^gen_(img|vid)_[\w-]+$/i.test(value);
}

/**
 * ↔ OpenMAIC resolveImageIds
 * 无 mapping 时：去掉无法解析的 img_N，保留 gen_img_* 占位与真实 URL。
 */
export function resolveImageIds(
  elements: RawEl[],
  imageMapping?: Record<string, string>,
  generatedMediaMapping?: Record<string, string>,
): RawEl[] {
  return elements
    .map((el) => {
      if (el.type === 'image') {
        const src = String((el as Record<string, unknown>).src ?? '').trim();
        if (!src) return null;
        if (isImageIdReference(src)) {
          if (imageMapping?.[src]) {
            return { ...el, src: imageMapping[src] } as RawEl;
          }
          return null;
        }
        if (isGeneratedMediaId(src)) {
          if (generatedMediaMapping?.[src]) {
            return { ...el, src: generatedMediaMapping[src] } as RawEl;
          }
          return el;
        }
      }
      if (el.type === 'video') {
        const video = el as Record<string, unknown>;
        const src = typeof video.src === 'string' ? video.src : '';
        const mediaRef = typeof video.mediaRef === 'string' ? video.mediaRef : '';
        if (!src && !mediaRef) return null;
        const token = src || mediaRef;
        if (isGeneratedMediaId(token)) {
          if (generatedMediaMapping?.[token]) {
            return { ...el, src: generatedMediaMapping[token] } as RawEl;
          }
          return el;
        }
      }
      return el;
    })
    .filter((el): el is RawEl => el !== null);
}

/** 解析 viewBox 为 [w, h] 数值对（OpenMAIC 兼容 string / array）。 */
function parseViewBox(el: RawEl): [number, number] {
  const w = Number(el.width) || 100;
  const h = Number(el.height) || 100;
  const vb = (el as Record<string, unknown>).viewBox;
  if (Array.isArray(vb) && vb.length >= 2) {
    return [Number(vb[0]) || w, Number(vb[1]) || h];
  }
  if (typeof vb === 'string') {
    const parts = vb.split(/\s+/).map(Number).filter((n) => !Number.isNaN(n));
    if (parts.length >= 4) return [parts[2], parts[3]];
    if (parts.length >= 2) return [parts[0], parts[1]];
  }
  return [w, h];
}

/**
 * 为各类型元素补全缺失字段、过滤不支持类型。
 * line 额外做坐标归一化；table 支持将 string[][] 转为 TableCell[][]。
 */
export function fixElementDefaults(elements: RawEl[]): RawEl[] {
  const theme = DEFAULT_SLIDE_THEME;
  return elements
    .filter((el) => SUPPORTED_TYPES.has(String(el.type)))
    .map((el) => {
      if (el.type === 'line') {
        const line = normalizeLineCoords(el) as Record<string, unknown>;
        if (!Array.isArray(line.points) || line.points.length !== 2) line.points = ['', ''];
        if (!Array.isArray(line.start)) {
          line.start = [0, 0];
        }
        if (!Array.isArray(line.end)) {
          line.end = [Number(el.width) || 100, 0];
        }
        if (!line.style) line.style = 'solid';
        if (!line.color) line.color = '#333333';
        if (typeof line.width !== 'number') line.width = 3;
        return line as RawEl;
      }

      if (el.type === 'text') {
        const text = { ...el } as Record<string, unknown>;
        if (!text.defaultFontName) text.defaultFontName = theme.fontName;
        if (!text.defaultColor) text.defaultColor = theme.fontColor;
        if (!text.content) text.content = '';
        return text as RawEl;
      }

      if (el.type === 'shape') {
        const shape = { ...el } as Record<string, unknown>;
        const w = Number(el.width) || 100;
        const h = Number(el.height) || 100;
        const [vbW, vbH] = parseViewBox(el);
        shape.viewBox = [vbW, vbH];
        if (!shape.path) {
          shape.path = `M0 0 L${w} 0 L${w} ${h} L0 ${h} Z`;
        }
        if (!shape.fill) shape.fill = theme.themeColors[0];
        if (shape.fixedRatio === undefined) shape.fixedRatio = false;
        return shape as RawEl;
      }

      if (el.type === 'latex') {
        const latex = { ...el } as Record<string, unknown>;
        if (!latex.color) latex.color = '#333333';
        if (!latex.align) latex.align = 'center';
        return latex as RawEl;
      }

      if (el.type === 'image') {
        const image = { ...el } as Record<string, unknown>;
        if (image.fixedRatio === undefined) image.fixedRatio = true;
        if (!image.src) image.src = '';
        return image as RawEl;
      }

      if (el.type === 'chart') {
        const chart = { ...el } as Record<string, unknown>;
        if (!chart.chartType) chart.chartType = 'bar';
        const data = chart.data as Record<string, unknown> | undefined;
        if (!data || !Array.isArray(data.labels)) {
          chart.data = { labels: ['A', 'B'], legends: ['Series'], series: [[1, 2]] };
        }
        if (!Array.isArray(chart.themeColors) || !(chart.themeColors as string[]).length) {
          chart.themeColors = theme.themeColors;
        }
        return chart as RawEl;
      }

      if (el.type === 'table') {
        const table = { ...el } as Record<string, unknown>;
        if (!table.outline) table.outline = { width: 1, color: '#cbd5e1', style: 'solid' };
        if (!table.theme) table.theme = { color: theme.themeColors[0] };
        if (!Array.isArray(table.colWidths)) table.colWidths = [0.5, 0.5];
        if (typeof table.cellMinHeight !== 'number') table.cellMinHeight = 36;
        const rawData = table.data;
        // LLM 有时输出 string[][] 而非 TableCell[][]
        if (Array.isArray(rawData) && rawData.length > 0) {
          const first = rawData[0];
          if (Array.isArray(first) && (typeof first[0] === 'string' || typeof first[0] === 'number')) {
            table.data = (rawData as string[][]).map((row, ri) =>
              row.map((text, ci) => ({
                id: `cell_${ri}_${ci}`,
                colspan: 1,
                rowspan: 1,
                text: String(text),
              })),
            );
          }
        }
        return table as RawEl;
      }

      if (el.type === 'video') {
        const video = { ...el } as Record<string, unknown>;
        if (!video.src && video.mediaRef) video.src = String(video.mediaRef);
        if (!video.src) video.src = '';
        video.autoplay = false;
        return video as RawEl;
      }

      return el;
    });
}

/**
 * 为 latex 元素预渲染 KaTeX HTML；渲染失败或缺 latex 字段的项被丢弃。
 */
export function processLatexElements(elements: RawEl[]): RawEl[] {
  return elements
    .map((el) => {
      if (el.type !== 'latex') return el;
      const latexStr = el.latex as string | undefined;
      if (!latexStr) return null;
      try {
        const html = katex.renderToString(latexStr, {
          throwOnError: false,
          displayMode: true,
          output: 'html',
        });
        return { ...el, html, fixedRatio: true };
      } catch {
        return null;
      }
    })
    .filter((el): el is RawEl => el !== null);
}

/** 进程内递增序号，保证同批次 id 唯一。 */
let _seq = 0;

/**
 * 为缺 id 的元素生成 `{type}_{timestamp}_{seq}_{index}` 并强制数值化几何字段。
 */
export function assignElementIds(elements: RawEl[]): PPTElement[] {
  return elements.map((el, i) => ({
    ...el,
    id: typeof el.id === 'string' && el.id ? el.id : `${el.type}_${Date.now()}_${_seq++}_${i}`,
    left: Number(el.left) || 0,
    top: Number(el.top) || 0,
    width: Number(el.width) || 100,
    height: Number(el.height) || 50,
    rotate: Number(el.rotate) || 0,
  })) as PPTElement[];
}

/**
 * 规范化幻灯片背景；缺失或非法时回退白色纯色。
 */
export function normalizeBackground(bg?: GeneratedSlideData['background']): SlideBackground | undefined {
  if (!bg) return { type: 'solid', color: '#ffffff' };
  if (bg.type === 'solid' && bg.color) return { type: 'solid', color: bg.color };
  if (bg.type === 'gradient' && bg.gradient) return { type: 'gradient', gradient: bg.gradient };
  return { type: 'solid', color: '#ffffff' };
}

/**
 * ↔ OpenMAIC scene-generator generateSlideContent 后处理链（不做 normalizeSlideElements）。
 */
export function processSlideElementsFromLLM(
  raw: GeneratedSlideData | null,
): { elements: PPTElement[]; background: SlideBackground | undefined } {
  if (!raw?.elements || !Array.isArray(raw.elements) || raw.elements.length === 0) {
    return { elements: [], background: normalizeBackground(raw?.background) };
  }

  const fixed = fixElementDefaults(raw.elements);
  const withLatex = processLatexElements(fixed);
  const resolved = resolveImageIds(withLatex);
  const elements = assignElementIds(resolved);

  return {
    elements,
    background: normalizeBackground(raw.background),
  };
}
