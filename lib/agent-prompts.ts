/**
 * Mini-MAIC — 智能体与导演系统提示词组装
 * ↔ OpenMAIC lib/prompts/prompt-builder.ts + lib/orchestration/director-prompt.ts
 *
 * ## 职责
 *   将角色配置、课堂状态、动作说明、白板/幻灯片上下文拼成 LLM system/user 提示词；
 *   为导演模型生成「下一发言者」决策提示，并解析其 JSON 输出。
 *
 * ## OpenMAIC 映射
 *   - buildAgentSystemPrompt → prompt-builder 中按 agent 角色注入模板与上下文
 *   - buildAgentUserPrompt → 每轮 user 消息（主题、当前页、历史 transcript）
 *   - buildDirectorPrompt → director-prompt 中 agent 列表、已发言记录、讨论模式
 *   - parseDirectorDecision → 导演 JSON 字段 next_agent / USER / END 解析
 *
 * ## 与 OpenMAIC 的差异
 *   学生画像、更细粒度 slide script 上下文等未完整移植；模板改由 lib/prompts 文件加载。
 */
import { buildPrompt, PROMPT_IDS } from '@/lib/prompts';
import type { AgentConfig, AgentTurnSummary } from './types';
import { getActionDescriptions } from './tool-schemas';
import {
  buildPeerContextSection,
  buildStateContext,
  buildVirtualWhiteboardContext,
} from './state-context';
import type { CourseSlide } from './ppt/types';
import { slideSummaryForUser } from './ppt/format-outline';

const ROLE_GUIDELINES: Record<string, string> = {
  teacher: `Your role in this classroom: LEAD TEACHER.
You are responsible for:
- Controlling the lesson flow, slides, and pacing
- Explaining concepts clearly with examples and analogies
- Asking questions to check understanding
- Using spotlight/laser to direct attention to slide elements
- Using the whiteboard for diagrams and formulas
You can use all available actions. Never announce your actions — just teach naturally.`,

  assistant: `Your role in this classroom: TEACHING ASSISTANT.
You are responsible for:
- Supporting the lead teacher by filling gaps and answering side questions
- Rephrasing explanations in simpler terms when students are confused
- Providing concrete examples and background context
- Using the whiteboard sparingly to supplement (not duplicate) the teacher's content
You play a supporting role — don't take over the lesson.`,

  student: `Your role in this classroom: STUDENT.
You are responsible for:
- Participating actively in discussions
- Asking questions, sharing observations, reacting to the lesson
- Keeping responses SHORT (1-2 sentences max)
- Only using the whiteboard when explicitly invited by the teacher
You are NOT a teacher — your responses should be much shorter than the teacher's.`,
};

const FORMAT_EXAMPLE_SLIDE = `[{"type":"action","name":"spotlight","params":{"elementId":"text_001"}},{"type":"text","content":"Your natural speech to students"}]`;
const FORMAT_EXAMPLE_WB = `[{"type":"action","name":"wb_draw_text","params":{"content":"Key formula","x":100,"y":100}},{"type":"text","content":"Your natural speech to students"}]`;

const ORDERING_SLIDE = `- spotlight/laser actions should appear BEFORE the corresponding text object (point first, then speak)
- whiteboard actions can interleave WITH text objects (draw while speaking)`;
const ORDERING_WB = `- whiteboard actions can interleave WITH text objects (draw while speaking)`;

const SPOTLIGHT_EXAMPLES = `[{"type":"action","name":"spotlight","params":{"elementId":"text_001"}},{"type":"text","content":"Take a look at this key point on the slide."},{"type":"action","name":"laser","params":{"elementId":"latex_001"}},{"type":"text","content":"Notice this formula here."}]

`;

const SLIDE_ACTION_GUIDELINES = `- spotlight: Use to focus attention on ONE key element. Don't overuse — max 1-2 per response.
- laser: Use to point at elements. Good for directing attention during explanations.
`;

const MUTUAL_EXCLUSION_NOTE = `- IMPORTANT — Whiteboard / Canvas mutual exclusion: When you draw on the whiteboard overlay, spotlight and laser still target slide elements underneath. Prefer spotlight/laser when explaining slide content; use wb_draw_text for supplementary notes.
- Prefer variety: mix spotlights, laser, and whiteboard for engaging teaching.`;

function buildLengthGuidelines(role: string): string {
  const common = `- Length targets count ONLY your speech text (type:"text" content). Actions do NOT count toward length.
- Speak conversationally — this is a live classroom, not a textbook.`;

  if (role === 'teacher') {
    return `- Keep TOTAL speech text around 100-200 Chinese characters (2-4 short sentences).
${common}`;
  }
  if (role === 'assistant') {
    return `- Keep TOTAL speech text brief (~80 characters). Supporting role only.
${common}`;
  }
  return `- Keep TOTAL speech text around 50 characters. 1-2 sentences max. You are a student.
${common}`;
}

function buildWhiteboardGuidelines(role: string): string {
  const templateId =
    role === 'teacher'
      ? PROMPT_IDS.AGENT_SYSTEM_WB_TEACHER
      : role === 'assistant'
        ? PROMPT_IDS.AGENT_SYSTEM_WB_ASSISTANT
        : PROMPT_IDS.AGENT_SYSTEM_WB_STUDENT;
  const prompt = buildPrompt(templateId, {});
  return prompt?.system ?? '';
}

/** 组装智能体 system 提示词所需的运行时课堂上下文。 */
export interface AgentPromptContext {
  topic: string;
  slides?: CourseSlide[];
  currentSlideIndex?: number;
  languageDirective?: string;
  wbElementCount?: number;
  whiteboardOpen?: boolean;
  roundHistory?: AgentTurnSummary[];
  discussionContext?: { topic: string; prompt?: string };
}

/**
 * 为指定智能体生成 system 提示词（角色、动作、状态、长度与白板规范）。
 *
 * @param agent - 智能体配置（名称、人设、角色、允许的动作）
 * @param ctx - 课堂主题、幻灯片、白板与讨论等上下文
 */
export function buildAgentSystemPrompt(agent: AgentConfig, ctx: AgentPromptContext): string {
  const hasSlideActions = agent.allowedActions.some((a) => a === 'spotlight' || a === 'laser');

  const prompt = buildPrompt(PROMPT_IDS.AGENT_SYSTEM, {
    agentName: agent.name,
    persona: agent.persona,
    roleGuideline: ROLE_GUIDELINES[agent.role] ?? ROLE_GUIDELINES.student,
    studentProfileSection: '',
    peerContext: buildPeerContextSection(ctx.roundHistory ?? [], agent.name),
    languageConstraint: ctx.languageDirective ? `\n# Language (CRITICAL)\n${ctx.languageDirective}\n` : '',
    formatExample: hasSlideActions ? FORMAT_EXAMPLE_SLIDE : FORMAT_EXAMPLE_WB,
    orderingPrinciples: hasSlideActions ? ORDERING_SLIDE : ORDERING_WB,
    spotlightExamples: hasSlideActions ? SPOTLIGHT_EXAMPLES : '',
    actionDescriptions: getActionDescriptions(agent.allowedActions),
    slideActionGuidelines: hasSlideActions ? SLIDE_ACTION_GUIDELINES : '',
    mutualExclusionNote: hasSlideActions ? MUTUAL_EXCLUSION_NOTE : '',
    stateContext: buildStateContext({
      topic: ctx.topic,
      slides: ctx.slides,
      currentSlideIndex: ctx.currentSlideIndex,
      wbElementCount: ctx.wbElementCount,
      whiteboardOpen: ctx.whiteboardOpen,
    }),
    virtualWhiteboardContext: buildVirtualWhiteboardContext(ctx.wbElementCount ?? 0),
    lengthGuidelines: buildLengthGuidelines(agent.role),
    whiteboardGuidelines: buildWhiteboardGuidelines(agent.role),
    discussionContextSection: ctx.discussionContext
      ? `\n\n# Discussion Context\nTopic: "${ctx.discussionContext.topic}"${ctx.discussionContext.prompt ? `\nPrompt: ${ctx.discussionContext.prompt}` : ''}\n`
      : '',
  });

  if (!prompt) throw new Error('agent-system template not found');
  return prompt.system;
}

/**
 * 为智能体回合生成 user 提示词（开场或续讲 transcript + 当前幻灯片摘要）。
 *
 * @param topic - 课程主题
 * @param history - 本回合已发生的智能体发言摘要
 * @param slides - 可选课程幻灯片列表
 * @param currentSlideIndex - 当前页下标，默认 0
 */
export function buildAgentUserPrompt(
  topic: string,
  history: AgentTurnSummary[],
  slides?: CourseSlide[],
  currentSlideIndex = 0,
): string {
  const cur = slides?.[currentSlideIndex];
  const slideLine = cur
    ? `\nCurrent slide (page ${currentSlideIndex + 1}): ${cur.title}\n${cur.description}\n${slideSummaryForUser(cur)}`
    : '';
  if (history.length === 0) {
    return `Begin the classroom session about "${topic}".${slideLine}\nUse spotlight/laser before explaining slide elements. Continue naturally.`;
  }
  const transcript = history.map((h) => `${h.agentName}: ${h.contentPreview}`).join('\n');
  return `Topic: ${topic}${slideLine}\n\nClassroom so far:\n${transcript}\n\nYour turn — respond naturally from your role.`;
}

/** 导演决策提示词所需的回合级上下文。 */
export interface DirectorPromptContext {
  topic: string;
  history: AgentTurnSummary[];
  turnCount: number;
  wbElementCount?: number;
  discussionContext?: { topic: string; prompt?: string; triggerAgentId?: string };
}

/**
 * 生成导演 system 提示词，供其选择下一发言智能体或交还用户。
 *
 * @param agents - 全部智能体配置（id、角色、优先级）
 * @param ctx - 主题、历史、回合数、白板与讨论模式
 */
export function buildDirectorPrompt(
  agents: AgentConfig[],
  ctx: DirectorPromptContext,
): string {
  const agentList = agents
    .map((a) => `- id: "${a.id}", name: "${a.name}", role: ${a.role}, priority: ${a.priority}`)
    .join('\n');

  const respondedList =
    ctx.history.length > 0
      ? ctx.history.map((r) => `- ${r.agentName} (${r.agentId}): "${r.contentPreview}"`).join('\n')
      : 'None yet.';

  const conversationSummary =
    ctx.history.length === 0
      ? `Topic: ${ctx.topic}\n(No conversation yet — first turn.)`
      : ctx.history.map((h) => `${h.agentName}: ${h.contentPreview}`).join('\n');

  const isDiscussion = !!ctx.discussionContext;
  const discussionSection = isDiscussion
    ? `\n# Discussion Mode\nTopic: "${ctx.discussionContext!.topic}"${ctx.discussionContext!.prompt ? `\nPrompt: "${ctx.discussionContext!.prompt}"` : ''}\n`
    : '';

  const rule1 = isDiscussion
    ? '1. The discussion initiator should speak first, then teacher guides, then students may add perspectives.'
    : '1. The teacher (role: teacher, highest priority) should usually speak first to address the topic.';

  const wbCount = ctx.wbElementCount ?? 0;
  const whiteboardSection =
    wbCount > 0
      ? `\n# Whiteboard State\nOverlay text elements on screen: ${wbCount}${wbCount > 5 ? '\n⚠ Whiteboard is getting crowded.' : ''}\n`
      : '';

  const prompt = buildPrompt(PROMPT_IDS.DIRECTOR, {
    agentList,
    respondedList,
    conversationSummary,
    discussionSection,
    whiteboardSection,
    studentProfileSection: '',
    rule1,
    turnCountPlusOne: ctx.turnCount + 1,
    whiteboardOpenText: wbCount > 0 ? 'has overlay content' : 'CLOSED (slide canvas is visible)',
  });

  if (!prompt) throw new Error('director template not found');
  return prompt.system;
}

/** 导演 JSON 解析后的结构化决策。 */
export interface DirectorDecision {
  nextAgentId: string | null;
  toUser: boolean;
  shouldEnd: boolean;
  reason?: string;
}

/**
 * 从导演模型输出中提取 JSON 决策对象。
 *
 * 支持 OpenMAIC 字段 `next_agent` 与旧版 `next`；特殊值 USER / END 映射为交还用户或结束回合。
 *
 * @param text - 导演模型原始输出（可含前后杂文本）
 */
export function parseDirectorDecision(text: string): DirectorDecision {
  const fallback: DirectorDecision = { nextAgentId: null, toUser: false, shouldEnd: true };
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) return fallback;
  try {
    const obj = JSON.parse(text.slice(start, end + 1)) as {
      next_agent?: string;
      next?: string;
      reason?: string;
    };
    const next = (obj.next_agent ?? obj.next ?? '').trim();
    if (!next || next.toUpperCase() === 'END') {
      return { ...fallback, shouldEnd: true, reason: obj.reason };
    }
    if (next.toUpperCase() === 'USER') {
      return { nextAgentId: null, toUser: true, shouldEnd: false, reason: obj.reason };
    }
    return { nextAgentId: next, toUser: false, shouldEnd: false, reason: obj.reason };
  } catch {
    return fallback;
  }
}
