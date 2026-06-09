/**
 * Mini-MAIC — 幻灯片默认主题
 * ↔ OpenMAIC scene-generator createSceneWithActions defaultTheme
 */

export interface SlideTheme {
  backgroundColor: string;
  themeColors: string[];
  fontColor: string;
  fontName: string;
  outline: { color: string; width: number; style: string };
}

/** OpenMAIC 默认 Office 风格主题色板 */
export const DEFAULT_SLIDE_THEME: SlideTheme = {
  backgroundColor: '#ffffff',
  themeColors: ['#5b9bd5', '#ed7d31', '#a5a5a5', '#ffc000', '#4472c4', '#70ad47'],
  fontColor: '#333333',
  fontName: 'Microsoft YaHei',
  outline: { color: '#d14424', width: 2, style: 'solid' },
};
