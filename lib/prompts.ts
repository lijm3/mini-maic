/**
 * Mini-MAIC — Prompt Builders
 * ↔ OpenMAIC lib/orchestration/prompt-builder.ts   (agent system prompt)
 *   lib/orchestration/tool-schemas.ts               (getActionDescriptions — the action vocabulary)
 *   lib/orchestration/director-prompt.ts            (buildDirectorPrompt + parseDirectorDecision)
 *
 * This is where we "teach" the LLM to emit typed actions. Note the mechanism:
 * NOT tool-calling, NOT generateObject — we describe an action vocabulary and a
 * JSON-array output contract in the prompt, then parse the model's text (see
 * parser.ts). That is exactly how the real OpenMAIC online path works.
 */

import type { AgentConfig, ActionType, AgentTurnSummary } from './types';

/** The single slide we render. The teacher can spotlight these element ids.
 *  ↔ in OpenMAIC the addressable element ids come from the live scene/storeState. */
export const SLIDE_ELEMENTS = [
  { id: 'title', label: '标题框' },
  { id: 'img_1', label: '主图(示意图占位)' },
  { id: 'point_1', label: '要点框' },
] as const;

/** ↔ tool-schemas.ts getActionDescriptions — one description line per action. */
const ACTION_DOCS: Record<ActionType, string> = {
  speech: '说话/讲解。直接用 text 项表达,不要写成 action(见下方输出格式)。',
  wb_draw_text:
    '在白板上写一段文字(公式/步骤/要点)。params: { content: string, x: number(0-100), y: number(0-100), color?: string, fontSize?: number }',
  spotlight:
    '聚光灯高亮一个幻灯片元素,其余变暗。少用,一次最多 1 个。params: { elementId: string, dimOpacity?: number }。可用 elementId:' +
    SLIDE_ELEMENTS.map((e) => `"${e.id}"(${e.label})`).join('、'),
};

function actionVocabulary(allowed: ActionType[]): string {
  const lines = allowed
    .filter((a) => a !== 'speech') // speech is expressed as text items, documented in OUTPUT_FORMAT
    .map((a) => `- ${a}: ${ACTION_DOCS[a]}`);
  if (lines.length === 0) return '(你没有白板/幻灯片动作可用,只能说话。)';
  return lines.join('\n');
}

/** The JSON-array output contract. ↔ stateless-generate.ts module header. */
const OUTPUT_FORMAT = `## 输出格式(务必严格遵守)
只输出一个 JSON 数组,前后不要任何说明文字、不要 markdown 代码围栏。数组里两种元素可自由交错:
- 讲话:{"type":"text","content":"要说给学生听的自然语言"}
- 动作:{"type":"action","name":"<动作名>","params":{ ... }}
按你"边讲边做"的真实顺序排列(例:先说一句 → 画白板 → 再说一句 → 聚光灯)。
text 就是要被朗读出来的话,不要在 text 里描述你正在做的动作。`;

export function buildAgentSystemPrompt(agent: AgentConfig, topic: string): string {
  return `${agent.persona}

## 本节课主题
${topic}

## 你可用的动作
${actionVocabulary(agent.allowedActions)}

${OUTPUT_FORMAT}`;
}

/** The "user" turn handed to the agent: the topic + transcript so far.
 *  ↔ OpenMAIC threads real message history with role mapping; we render a simple
 *  transcript string — same idea, less ceremony. */
export function buildAgentUserPrompt(topic: string, history: AgentTurnSummary[]): string {
  if (history.length === 0) {
    return `请开始关于「${topic}」的课堂。`;
  }
  const transcript = history.map((h) => `${h.agentName}: ${h.contentPreview}`).join('\n');
  return `课堂主题:${topic}\n\n目前为止的课堂记录:\n${transcript}\n\n现在轮到你了,从你的角色出发,自然地接下去。`;
}

// ==================== Director ====================
// ↔ director-prompt.ts buildDirectorPrompt + parseDirectorDecision

export function buildDirectorPrompt(
  agents: AgentConfig[],
  topic: string,
  history: AgentTurnSummary[],
  turnCount: number,
): string {
  const roster = agents.map((a) => `- ${a.id}: ${a.name}(${a.role})`).join('\n');
  const transcript =
    history.length === 0
      ? '(还没有人发言)'
      : history.map((h) => `${h.agentName}: ${h.contentPreview}`).join('\n');
  return `你是课堂的导演(director),负责决定下一个该谁发言,让这堂关于「${topic}」的课自然推进。

可选发言者:
${roster}

已进行轮次:${turnCount}
课堂记录:
${transcript}

规则:
- 老师讲解之后,通常让学生提问或回应,形成一问一答
- 不要让同一个人连续讲太多轮,会单调
- 当这个小节已经讲得比较完整(大约 6 轮发言以上),就结束

只回复一个 JSON 对象,前后不要任何其他内容:
{"next":"<agentId 或 USER 或 END>","reason":"一句话理由"}
- next 填某个 agentId = 让他发言
- next 填 "USER" = 把话筒交给真人用户
- next 填 "END" = 结束本节讨论`;
}

export interface DirectorDecision {
  nextAgentId: string | null;
  toUser: boolean;
  shouldEnd: boolean;
  reason?: string;
}

/** Parse the director's JSON decision; tolerant of junk around the object. */
export function parseDirectorDecision(text: string): DirectorDecision {
  const fallback: DirectorDecision = { nextAgentId: null, toUser: false, shouldEnd: true };
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) return fallback;
  try {
    const obj = JSON.parse(text.slice(start, end + 1)) as { next?: string; reason?: string };
    const next = (obj.next || '').trim();
    if (!next || next.toUpperCase() === 'END') return { ...fallback, reason: obj.reason };
    if (next.toUpperCase() === 'USER') {
      return { nextAgentId: null, toUser: true, shouldEnd: false, reason: obj.reason };
    }
    return { nextAgentId: next, toUser: false, shouldEnd: false, reason: obj.reason };
  } catch {
    return fallback;
  }
}
