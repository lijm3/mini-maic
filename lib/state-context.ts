/**
 * Mini-MAIC — 智能体提示词中的课堂状态上下文
 * ↔ OpenMAIC lib/summarizers/state-context.ts
 *
 * ## 职责
 *   将主题、幻灯片目录、当前页元素、白板开关与 overlay 元素数格式化为
 *   纯文本段落，注入 agent system 提示词；并汇总同轮同伴发言摘要。
 *
 * ## OpenMAIC 映射
 *   - buildStateContext → 原版 state summarizer 的 Mode / Slides / Elements 段
 *   - buildVirtualWhiteboardContext → 本轮白板变更提示
 *   - buildPeerContextSection → 同轮其他智能体发言 peer context
 *
 * ## 与 OpenMAIC 的差异
 *   无长对话摘要、无 slide script 播放进度；幻灯片列表最多展示前 6 页标题。
 */
import type { CourseSlide } from './ppt/types';
import { formatElementsForPrompt } from './ppt/format-elements';

/** buildStateContext 的输入：课堂模式下的主题、幻灯片与白板快照。 */
export interface AgentStateContextInput {
  topic: string;
  slides?: CourseSlide[];
  currentSlideIndex?: number;
  wbElementCount?: number;
  whiteboardOpen?: boolean;
}

/**
 * 生成智能体可见的课堂状态文本（模式、白板、主题、当前页元素与幻灯片目录）。
 *
 * @param input - 主题、幻灯片数组、当前页下标、白板开关与 overlay 元素数
 */
export function buildStateContext(input: AgentStateContextInput): string {
  const lines: string[] = [];
  lines.push('Mode: classroom');
  lines.push(
    `Whiteboard: ${input.whiteboardOpen ? 'OPEN (slide canvas may be obscured)' : 'closed (slide canvas is visible)'}`,
  );
  lines.push(`Course topic: ${input.topic}`);

  const slides = input.slides ?? [];
  lines.push(`Total slides: ${slides.length}`);

  const idx = input.currentSlideIndex ?? 0;
  const cur = slides[idx];
  if (cur) {
    lines.push(`Current slide: "${cur.title}" (index ${idx}, id: ${cur.id})`);
    const elements = cur.canvas.elements;
    if (elements.length > 0) {
      lines.push(`Current slide elements (${elements.length}):`);
      lines.push(formatElementsForPrompt(elements));
    }
  }

  if (slides.length > 0) {
    const summary = slides
      .slice(0, 6)
      .map((s, i) => `  ${i + 1}. ${s.title}${i === idx ? ' ← current' : ''}`)
      .join('\n');
    lines.push(`Slides:\n${summary}`);
  }

  if ((input.wbElementCount ?? 0) > 0) {
    lines.push(`Whiteboard overlay elements on screen: ${input.wbElementCount}`);
  }

  return lines.join('\n');
}

/**
 * 当 overlay 白板上已有文字块时，追加「本轮白板变更」提示段。
 *
 * @param wbCount - 当前屏幕上可见的白板文字元素数量
 */
export function buildVirtualWhiteboardContext(wbCount: number): string {
  if (wbCount <= 0) return '';
  return `\nWhiteboard Changes This Round: ${wbCount} text element(s) visible on the overlay whiteboard.`;
}

/**
 * 从本回合历史中过滤除自己外的同伴发言，生成 Peer Context 小节。
 *
 * @param history - 本回合各智能体发言摘要
 * @param selfName - 当前智能体名称，用于排除自身
 */
export function buildPeerContextSection(
  history: { agentName: string; contentPreview: string }[],
  selfName: string,
): string {
  const peers = history.filter((h) => h.agentName !== selfName);
  if (peers.length === 0) return '';
  const lines = peers.map((p) => `- ${p.agentName}: "${p.contentPreview.slice(0, 120)}"`);
  return `\n# Peer Context (this round)\n${lines.join('\n')}\n`;
}
