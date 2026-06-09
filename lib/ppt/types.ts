/**
 * Mini-MAIC — PPT 幻灯片领域类型
 * ↔ OpenMAIC lib/types/slides.ts + pipeline-types GeneratedSlideData
 *
 * ## 职责
 *   定义画布尺寸常量、各元素类型（text/shape/line/latex/image/chart/table/video）、
 *   LLM 原始输出形状（GeneratedSlideData）、Stage1 大纲（SceneOutline）、
 *   以及完整课程页（CourseSlide = 大纲 + canvas + 讲解脚本）。
 *
 * ## 在流水线中的位置
 *   贯穿 Stage1（大纲）→ Stage2（画布 JSON）→ Stage2b（script）→ 前端渲染/播放；
 *   被 post-process、normalize-elements、generate-slide-*、play-slide-script 等模块共享引用。
 */

/** 逻辑画布宽度（px），与 OpenMAIC 16:9 幻灯片坐标系一致。 */
export const CANVAS_WIDTH = 1000;
/** 逻辑画布高度（px），16:9 比例。 */
export const CANVAS_HEIGHT = 562.5;
/** 视口高宽比，供 PptScreenCanvas 缩放。 */
export const VIEWPORT_RATIO = CANVAS_HEIGHT / CANVAS_WIDTH;

import type { SlideTheme } from './theme';

/** 幻灯片背景：纯色或渐变。 */
export interface SlideBackground {
  type: 'solid' | 'gradient';
  color?: string;
  gradient?: {
    type: 'linear' | 'radial';
    colors: Array<{ pos: number; color: string }>;
    rotate: number;
  };
}

/** 所有画布元素的公共几何与标识字段。 */
interface PPTBaseElement {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  rotate: number;
  name?: string;
}

/** 富文本块，content 为 HTML 片段。 */
export interface PPTTextElement extends PPTBaseElement {
  type: 'text';
  content: string;
  defaultFontName: string;
  defaultColor: string;
  fill?: string;
  lineHeight?: number;
  opacity?: number;
}

/** SVG path 形状，常用于背景色块与装饰线。 */
export interface PPTShapeElement extends PPTBaseElement {
  type: 'shape';
  path: string;
  viewBox: [number, number];
  fill: string;
  fixedRatio: boolean;
  outline?: { width?: number; color?: string; style?: string };
}

/** 折线/曲线连接器，start/end 为相对 left/top 的局部坐标。 */
export interface PPTLineElement extends PPTBaseElement {
  type: 'line';
  start: [number, number];
  end: [number, number];
  style: 'solid' | 'dashed' | 'dotted';
  color: string;
  points: [string, string];
  broken?: [number, number];
  broken2?: [number, number];
  curve?: [number, number];
  cubic?: [[number, number], [number, number]];
}

/** KaTeX 公式块，html 由 post-process 预渲染。 */
export interface PPTLatexElement extends PPTBaseElement {
  type: 'latex';
  latex: string;
  html?: string;
  color?: string;
  align?: 'left' | 'center' | 'right';
  fixedRatio?: boolean;
}

/** 图片元素，src 可为 URL 或占位符。 */
export interface PPTImageElement extends PPTBaseElement {
  type: 'image';
  src: string;
  fixedRatio: boolean;
}

export type ChartType = 'bar' | 'column' | 'line' | 'pie' | 'ring' | 'area' | 'radar' | 'scatter';

/** 图表数据：labels × legends 的 series 矩阵。 */
export interface ChartData {
  labels: string[];
  legends: string[];
  series: number[][];
}

/** 内置图表元素（bar/line/pie 等）。 */
export interface PPTChartElement extends PPTBaseElement {
  type: 'chart';
  chartType: ChartType;
  data: ChartData;
  themeColors: string[];
  fill?: string;
  textColor?: string;
  lineColor?: string;
}

/** 表格单元格。 */
export interface TableCell {
  id: string;
  colspan: number;
  rowspan: number;
  text: string;
  style?: {
    fontsize?: number;
    align?: 'left' | 'center' | 'right';
    backcolor?: string;
    bold?: boolean;
    color?: string;
  };
}

/** 表格元素，data 为二维单元格数组。 */
export interface PPTTableElement extends PPTBaseElement {
  type: 'table';
  outline: { width?: number; color?: string; style?: string };
  colWidths: number[];
  cellMinHeight: number;
  data: TableCell[][];
  theme?: { color: string };
}

/** 视频元素，mediaRef 为 LLM 生成的逻辑引用名。 */
export interface PPTVideoElement extends PPTBaseElement {
  type: 'video';
  src: string;
  mediaRef?: string;
  autoplay?: boolean;
}

/** 画布上所有可渲染元素的联合类型。 */
export type PPTElement =
  | PPTTextElement
  | PPTShapeElement
  | PPTLineElement
  | PPTLatexElement
  | PPTImageElement
  | PPTChartElement
  | PPTTableElement
  | PPTVideoElement;

/**
 * Stage2 LLM 原始 JSON 输出形状。
 * elements 在 fixElementDefaults 之前为松散 Record，字段可能缺失或类型不严格。
 */
export interface GeneratedSlideData {
  background?: SlideBackground;
  elements: Array<Record<string, unknown> & { type: string; left?: number; top?: number }>;
  remark?: string;
}

/**
 * Stage1 单页大纲 — 对齐 OpenMAIC SceneOutline（仅 slide 类型）。
 * keyPoints 供 Stage2 prompt 与左栏兜底 bullets 使用。
 */
export interface SceneOutline {
  title: string;
  description: string;
  keyPoints: string[];
  order: number;
}

/**
 * 完整课程幻灯片：Stage1 元数据 + Stage2 规范化 canvas + Stage2b 讲解脚本。
 * script 为 spotlight/speech 交错序列，对齐 OpenMAIC Scene.actions。
 */
export interface CourseSlide {
  id: string;
  title: string;
  description: string;
  canvas: {
    viewportSize: number;
    viewportRatio: number;
    elements: PPTElement[];
    background?: SlideBackground;
    theme?: SlideTheme;
  };
  /** OpenMAIC Scene.actions — spotlight+speech 交错序列 */
  script?: import('@/lib/types').OutputItem[];
}
