/**
 * Mini-MAIC — 文本元素高度查表与估算
 * ↔ OpenMAIC slide-content/system.md 高度规则（lines 450-463）
 *
 * ## 职责
 *   根据 HTML 内容、容器宽度估算 text 元素应有高度，
 *   防止 LLM 给出的 height 过小导致文字溢出或被 clamp 裁切。
 *
 * ## 在流水线中的位置
 *   normalize-elements（normalizeTextHeights）、ensure-slide-structure（injectLeftBullets）、
 *   normalize-elements（clampElement 最小高度）均依赖本模块。
 *
 * ## 查表约定
 *   line-height=1.5，左右各 10px padding；行数 1-5 对应 HEIGHT_TABLE 各档。
 */

/** 字号 → 行数(1-5) → 像素高度。与 OpenMAIC prompt 中的表格一致。 */
export const HEIGHT_TABLE: Record<number, number[]> = {
  14: [43, 64, 85, 106, 127],
  16: [46, 70, 94, 118, 142],
  18: [49, 76, 103, 130, 157],
  20: [52, 82, 112, 142, 172],
  24: [58, 94, 130, 166, 202],
  28: [64, 106, 148, 190, 232],
  32: [70, 118, 166, 214, 262],
  36: [76, 130, 184, 238, 292],
};

/** 查表支持的字号档位，用于就近匹配。 */
const FONT_SIZES = [14, 16, 18, 20, 24, 28, 32, 36] as const;

/**
 * 从 HTML 中解析最大 font-size（px）。
 * 无内联样式时按 h1/h2/h3 标签推断，默认 18px。
 */
export function parseMaxFontSize(html: string): number {
  const sizes: number[] = [];
  const re = /font-size:\s*(\d+(?:\.\d+)?)\s*px/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    sizes.push(Math.round(parseFloat(m[1])));
  }
  if (sizes.length === 0) {
    if (/<h1/i.test(html)) return 32;
    if (/<h2/i.test(html)) return 28;
    if (/<h3/i.test(html)) return 24;
    return 18;
  }
  return Math.max(...sizes);
}

/**
 * 估算文本在指定宽度下占用的行数。
 *
 * 按段落（</p>）分别计算换行；中文按 0.95×fontSize、英文按 0.55×fontSize 估字符宽。
 * 结果上限 10 行，并加 0.8 行安全余量（OpenMAIC Rule 2）。
 */
export function countTextLines(content: string, width: number, fontSize: number): number {
  const innerW = Math.max(40, width - 20);
  const charW = fontSize * (/[\u4e00-\u9fff]/.test(content) ? 0.95 : 0.55);
  const perLine = Math.max(1, Math.floor(innerW / charW));

  const parts = content.split(/<\/p>/i);
  let total = 0;
  for (const part of parts) {
    const text = part.replace(/<[^>]+>/g, '').trim();
    if (!text) continue;
    total += Math.max(1, Math.ceil(text.length / perLine));
  }
  if (total === 0) {
    const plain = content.replace(/<[^>]+>/g, '').trim();
    total = Math.max(1, Math.ceil(plain.length / perLine));
  }
  return Math.min(10, Math.ceil(total + 0.8));
}

/**
 * 根据字号与行数查表得像素高度。
 * 字号取最近档位；行数钳制在 1..row.length。
 */
export function lookupTextHeight(fontSize: number, lines: number): number {
  const fs = FONT_SIZES.reduce((best, s) =>
    Math.abs(s - fontSize) < Math.abs(best - fontSize) ? s : best,
  );
  const row = HEIGHT_TABLE[fs] ?? HEIGHT_TABLE[18];
  const idx = Math.min(Math.max(lines, 1), row.length) - 1;
  return row[idx];
}

/**
 * 综合入口：由 content + width 推算 text 元素应有高度。
 */
export function heightForTextElement(content: string, width: number): number {
  const fs = parseMaxFontSize(content);
  const lines = countTextLines(content, width, fs);
  return lookupTextHeight(fs, lines);
}
