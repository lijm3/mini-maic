/**
 * Mini-MAIC — 稀疏幻灯片富版式兜底
 *
 * 当 Stage2a 返回空 JSON / 元素过少 / 无右侧图示时，
 * 用确定性 OpenMAIC 风格双栏布局替换，避免「三条 bullet + 大片空白」。
 */

import katex from 'katex';
import { heightForTextElement } from './height-table';
import { DEFAULT_SLIDE_THEME } from './theme';
import type { PPTElement, SceneOutline } from './types';

const FONT = DEFAULT_SLIDE_THEME.fontName;
const TEXT = DEFAULT_SLIDE_THEME.fontColor;

const LEFT_PANEL = { left: 60, top: 148, width: 400, height: 340 };
const CARD_COLORS = ['#e8f4fc', '#f0fdf4', '#fef3c7'];
const ACCENT_COLORS = ['#5b9bd5', '#70ad47', '#ffc000'];

const KP_SUBTITLES: Record<string, string> = {
  定义与直观理解: '直角边、斜边、长度关系',
  为什么重要: '距离计算、测量、建模',
  与已学知识的联系: '三角形、平方、面积',
  关键公式或定理: 'a² + b² = c² 及变形',
  典型例题思路: '识别直角 → 列式 → 求解',
  常见误区: '斜边与直角边混淆、单位不统一',
  知识脉络回顾: '定义 → 公式 → 验证 → 应用',
  实际应用场景: '建筑测距、导航、工程估算',
  拓展思考: '勾股数、三维推广',
};

function plainText(html: string): string {
  return html.replace(/<[^>]+>/g, '').trim();
}

function leftSectionLabel(slideIndex: number, total: number): string {
  if (slideIndex === 0) return '概念地图';
  if (slideIndex >= total - 1) return '回顾总结';
  return '知识要点';
}

function renderLatex(latex: string): string {
  return katex.renderToString(latex, { throwOnError: false, displayMode: true, output: 'html' });
}

/** 判定画布是否过于空洞（无标题或右侧无图示）。 */
export function isSparseSlide(elements: PPTElement[]): boolean {
  if (elements.length < 5) return true;

  const hasTitle = elements.some(
    (e) => e.type === 'text' && e.top < 150 && plainText(e.content).length > 4,
  );

  const visualTypes = new Set(['shape', 'latex', 'line', 'chart', 'image']);
  const hasRightVisual = elements.some(
    (e) => visualTypes.has(e.type) && e.left >= 460,
  );

  return !hasTitle || !hasRightVisual;
}

function makeId(slideIndex: number, seq: number, prefix: string): string {
  return `${prefix}_fb_${slideIndex}_${seq}`;
}

function appendTitleBlock(
  out: PPTElement[],
  outline: SceneOutline,
  slideIndex: number,
  seq: { n: number },
): void {
  const titleContent = `<p style="font-size:32px;"><strong>${outline.title}</strong></p>`;
  const titleH = heightForTextElement(titleContent, 880);
  out.push({
    id: makeId(slideIndex, seq.n++, 'title'),
    type: 'text',
    left: 60,
    top: 42,
    width: 880,
    height: titleH,
    content: titleContent,
    defaultFontName: FONT,
    defaultColor: TEXT,
    rotate: 0,
  });
  out.push({
    id: makeId(slideIndex, seq.n++, 'shape_ul'),
    type: 'shape',
    left: 70,
    top: 42 + titleH + 8,
    width: 420,
    height: 3,
    path: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
    viewBox: [1, 1],
    fill: ACCENT_COLORS[0],
    fixedRatio: false,
    rotate: 0,
  });
}

function appendLeftConceptMap(
  out: PPTElement[],
  outline: SceneOutline,
  slideIndex: number,
  total: number,
  seq: { n: number },
): void {
  out.push({
    id: makeId(slideIndex, seq.n++, 'shape_left_bg'),
    type: 'shape',
    left: LEFT_PANEL.left,
    top: LEFT_PANEL.top,
    width: LEFT_PANEL.width,
    height: LEFT_PANEL.height,
    path: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
    viewBox: [1, 1],
    fill: '#f8fafc',
    fixedRatio: false,
    rotate: 0,
    outline: { width: 1, color: '#e2e8f0', style: 'solid' },
  });

  const label = leftSectionLabel(slideIndex, total);
  const labelContent = `<p style="font-size:20px;"><strong>${label}</strong></p>`;
  out.push({
    id: makeId(slideIndex, seq.n++, 'text_left_label'),
    type: 'text',
    left: 80,
    top: 162,
    width: 360,
    height: heightForTextElement(labelContent, 360),
    content: labelContent,
    defaultFontName: FONT,
    defaultColor: '#64748b',
    rotate: 0,
  });

  const points = outline.keyPoints.slice(0, 3);
  points.forEach((kp, i) => {
    const cardTop = 205 + i * 98;
    const sub = KP_SUBTITLES[kp] ?? (outline.description.slice(0, 24) || `关于「${kp}」的要点`);
    out.push({
      id: makeId(slideIndex, seq.n++, `shape_card_${i}`),
      type: 'shape',
      left: 75,
      top: cardTop,
      width: 8,
      height: 72,
      path: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
      viewBox: [1, 1],
      fill: ACCENT_COLORS[i % ACCENT_COLORS.length],
      fixedRatio: false,
      rotate: 0,
    });
    out.push({
      id: makeId(slideIndex, seq.n++, `shape_card_bg_${i}`),
      type: 'shape',
      left: 83,
      top: cardTop,
      width: 362,
      height: 72,
      path: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
      viewBox: [1, 1],
      fill: CARD_COLORS[i % CARD_COLORS.length],
      fixedRatio: false,
      rotate: 0,
    });
    const body = [
      `<p style="font-size:18px;"><strong>${i + 1}. ${kp}</strong></p>`,
      `<p style="font-size:14px;color:#64748b;">${sub}</p>`,
    ].join('');
    out.push({
      id: makeId(slideIndex, seq.n++, `text_card_${i}`),
      type: 'text',
      left: 98,
      top: cardTop + 8,
      width: 330,
      height: 56,
      content: body,
      defaultFontName: FONT,
      defaultColor: TEXT,
      rotate: 0,
    });
  });
}

function appendPythagorasTriangle(
  out: PPTElement[],
  slideIndex: number,
  seq: { n: number },
): void {
  const baseLeft = 520;
  const baseTop = 175;

  out.push({
    id: makeId(slideIndex, seq.n++, 'text_right_label'),
    type: 'text',
    left: baseLeft,
    top: 155,
    width: 400,
    height: 40,
    content: '<p style="font-size:20px;"><strong>直观模型</strong></p>',
    defaultFontName: FONT,
    defaultColor: TEXT,
    rotate: 0,
  });

  out.push({
    id: makeId(slideIndex, seq.n++, 'shape_tri'),
    type: 'shape',
    left: baseLeft + 40,
    top: baseTop,
    width: 220,
    height: 180,
    path: 'M 0 1 L 0 0 L 1 1 Z',
    viewBox: [1, 1],
    fill: '#fff7ed',
    fixedRatio: false,
    rotate: 0,
    outline: { width: 2, color: '#ed7d31', style: 'solid' },
  });

  const tri = { left: baseLeft + 40, top: baseTop };
  out.push({
    id: makeId(slideIndex, seq.n++, 'line_a'),
    type: 'line',
    left: tri.left,
    top: tri.top,
    width: 3,
    height: 180,
    start: [0, 0],
    end: [0, 180],
    style: 'solid',
    color: '#334155',
    points: ['', ''],
    rotate: 0,
  });
  out.push({
    id: makeId(slideIndex, seq.n++, 'line_b'),
    type: 'line',
    left: tri.left,
    top: tri.top + 180,
    width: 3,
    height: 220,
    start: [0, 0],
    end: [220, 0],
    style: 'solid',
    color: '#334155',
    points: ['', ''],
    rotate: 0,
  });
  out.push({
    id: makeId(slideIndex, seq.n++, 'line_c'),
    type: 'line',
    left: tri.left,
    top: tri.top,
    width: 3,
    height: 220,
    start: [0, 0],
    end: [220, 180],
    style: 'solid',
    color: '#d14424',
    points: ['', ''],
    rotate: 0,
  });

  const labels: Array<{ t: string; l: number; tp: number }> = [
    { t: 'a', l: tri.left - 22, tp: tri.top + 80 },
    { t: 'b', l: tri.left + 95, tp: tri.top + 188 },
    { t: 'c', l: tri.left + 115, tp: tri.top + 72 },
  ];
  labels.forEach((lb, i) => {
    out.push({
      id: makeId(slideIndex, seq.n++, `text_lbl_${i}`),
      type: 'text',
      left: lb.l,
      top: lb.tp,
      width: 36,
      height: 36,
      content: `<p style="font-size:22px;"><strong>${lb.t}</strong></p>`,
      defaultFontName: FONT,
      defaultColor: TEXT,
      rotate: 0,
    });
  });

  const latex = 'a^2 + b^2 = c^2';
  out.push({
    id: makeId(slideIndex, seq.n++, 'latex_core'),
    type: 'latex',
    left: baseLeft + 20,
    top: baseTop + 200,
    width: 420,
    height: 72,
    latex,
    html: renderLatex(latex),
    color: '#1e293b',
    align: 'center',
    fixedRatio: true,
    rotate: 0,
  });

  out.push({
    id: makeId(slideIndex, seq.n++, 'text_core_rel'),
    type: 'text',
    left: baseLeft,
    top: baseTop + 218,
    width: 120,
    height: 40,
    content: '<p style="font-size:16px;color:#64748b;">核心关系</p>',
    defaultFontName: FONT,
    defaultColor: '#64748b',
    rotate: 0,
  });
}

function appendFormulaPanel(
  out: PPTElement[],
  outline: SceneOutline,
  slideIndex: number,
  seq: { n: number },
): void {
  const baseLeft = 500;
  out.push({
    id: makeId(slideIndex, seq.n++, 'shape_right_bg'),
    type: 'shape',
    left: baseLeft,
    top: 148,
    width: 440,
    height: 340,
    path: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
    viewBox: [1, 1],
    fill: '#fff7ed',
    fixedRatio: false,
    rotate: 0,
    outline: { width: 1, color: '#fed7aa', style: 'solid' },
  });

  const formulas = [
    'a^2 + b^2 = c^2',
    'c = \\sqrt{a^2 + b^2}',
  ];
  formulas.forEach((f, i) => {
    out.push({
      id: makeId(slideIndex, seq.n++, `latex_f_${i}`),
      type: 'latex',
      left: baseLeft + 30,
      top: 175 + i * 88,
      width: 380,
      height: 64,
      latex: f,
      html: renderLatex(f),
      color: '#1e293b',
      align: 'center',
      fixedRatio: true,
      rotate: 0,
    });
  });

  const example = [
    '<p style="font-size:18px;"><strong>例题思路</strong></p>',
    '<p style="font-size:16px;">1. 确认三角形为直角三角形</p>',
    '<p style="font-size:16px;">2. 识别两条直角边 a、b，求斜边 c</p>',
    '<p style="font-size:16px;">3. 代入 c = √(a²+b²) 计算</p>',
  ].join('');
  out.push({
    id: makeId(slideIndex, seq.n++, 'text_example'),
    type: 'text',
    left: baseLeft + 24,
    top: 330,
    width: 392,
    height: heightForTextElement(example, 392),
    content: example,
    defaultFontName: FONT,
    defaultColor: TEXT,
    rotate: 0,
  });

  void outline;
}

function appendSummaryPanel(
  out: PPTElement[],
  outline: SceneOutline,
  slideIndex: number,
  seq: { n: number },
): void {
  const baseLeft = 500;
  out.push({
    id: makeId(slideIndex, seq.n++, 'shape_right_bg'),
    type: 'shape',
    left: baseLeft,
    top: 148,
    width: 440,
    height: 340,
    path: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
    viewBox: [1, 1],
    fill: '#f0fdf4',
    fixedRatio: false,
    rotate: 0,
    outline: { width: 1, color: '#bbf7d0', style: 'solid' },
  });

  const apps = [
    '📐 建筑：测角定边、校验垂直',
    '🧭 导航：两点直线距离估算',
    '📏 测量：梯子高度、斜坡长度',
  ];
  const content = [
    '<p style="font-size:20px;"><strong>应用场景</strong></p>',
    ...apps.map((a) => `<p style="font-size:17px;">${a}</p>`),
    `<p style="font-size:16px;color:#64748b;margin-top:8px;">${outline.description}</p>`,
  ].join('');
  out.push({
    id: makeId(slideIndex, seq.n++, 'text_apps'),
    type: 'text',
    left: baseLeft + 24,
    top: 168,
    width: 392,
    height: heightForTextElement(content, 392),
    content,
    defaultFontName: FONT,
    defaultColor: TEXT,
    rotate: 0,
  });
}

function appendGenericRightPanel(
  out: PPTElement[],
  outline: SceneOutline,
  slideIndex: number,
  seq: { n: number },
): void {
  const baseLeft = 500;
  out.push({
    id: makeId(slideIndex, seq.n++, 'shape_right_bg'),
    type: 'shape',
    left: baseLeft,
    top: 148,
    width: 440,
    height: 340,
    path: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
    viewBox: [1, 1],
    fill: '#e8f4fc',
    fixedRatio: false,
    rotate: 0,
  });

  const bullets = outline.keyPoints
    .slice(0, 4)
    .map((kp) => `<p style="font-size:18px;">• ${kp}</p>`)
    .join('');
  const body = [
    `<p style="font-size:22px;"><strong>${outline.title.split('—').pop()?.trim() ?? '要点'}</strong></p>`,
    bullets || `<p style="font-size:18px;">${outline.description}</p>`,
  ].join('');
  out.push({
    id: makeId(slideIndex, seq.n++, 'text_right'),
    type: 'text',
    left: baseLeft + 24,
    top: 168,
    width: 392,
    height: heightForTextElement(body, 392),
    content: body,
    defaultFontName: FONT,
    defaultColor: TEXT,
    rotate: 0,
  });
}

function isPythagorasTopic(topic: string, outline: SceneOutline): boolean {
  const blob = `${topic} ${outline.title} ${outline.description}`;
  return /勾股|直角三角形|毕达哥拉斯|pythagor/i.test(blob);
}

/**
 * 生成 OpenMAIC 风格双栏完整幻灯片（标题 + 左概念图 + 右图示/公式）。
 */
export function buildRichSlideLayout(
  outline: SceneOutline,
  topic: string,
  slideIndex: number,
  totalSlides: number,
): PPTElement[] {
  const out: PPTElement[] = [];
  const seq = { n: 0 };

  appendTitleBlock(out, outline, slideIndex, seq);
  appendLeftConceptMap(out, outline, slideIndex, totalSlides, seq);

  const pyth = isPythagorasTopic(topic, outline);
  if (pyth) {
    if (slideIndex === 0) appendPythagorasTriangle(out, slideIndex, seq);
    else if (slideIndex >= totalSlides - 1) appendSummaryPanel(out, outline, slideIndex, seq);
    else appendFormulaPanel(out, outline, slideIndex, seq);
  } else {
    appendGenericRightPanel(out, outline, slideIndex, seq);
  }

  return out;
}
