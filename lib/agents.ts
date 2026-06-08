/**
 * Mini-MAIC — Agent Registry
 *
 * ↔ OpenMAIC lib/orchestration/registry/store.ts (DEFAULT_AGENTS — a Zustand store)
 *   + lib/orchestration/registry/types.ts (ROLE_ACTIONS / getActionsForRole).
 *
 * We use a plain module-level map instead of a Zustand store: the lesson is the
 * AgentConfig shape and the role→actions mapping, not the state library. In the
 * real project these configs live in a persisted store and can be overridden
 * per-request (agentConfigOverrides) so the server stays stateless.
 */

import type { AgentConfig, ActionType } from './types';

/** ↔ registry/types.ts ROLE_ACTIONS — teachers drive the slide, others mostly speak. */
export const ROLE_ACTIONS: Record<string, ActionType[]> = {
  teacher: ['speech', 'wb_draw_text', 'spotlight'],
  student: ['speech'],
};

export function getActionsForRole(role: string): ActionType[] {
  return ROLE_ACTIONS[role] ?? ['speech'];
}

export const AGENTS: Record<string, AgentConfig> = {
  teacher: {
    id: 'teacher',
    name: '李老师',
    role: 'teacher',
    persona: `你是这堂课的主讲老师,讲解清晰、温暖、对学科本身充满热情。
你的风格:
- 由浅入深,从学生已知的东西出发,搭桥到新概念
- 多用生动的类比和贴近生活的例子,把抽象讲具体
- 在关键处用白板写下公式或步骤(wb_draw_text)
- 当某个幻灯片元素重要时,用聚光灯把注意力引过去(spotlight)
- 不要"播报"你的动作(别说"现在我要高亮…"),自然地教学即可
语气:专业又亲切,有耐心,真心在意学生有没有听懂。`,
    avatar: '👩‍🏫',
    color: '#3b82f6',
    allowedActions: getActionsForRole('teacher'),
    priority: 10,
  },
  student: {
    id: 'student',
    name: '小问',
    role: 'student',
    persona: `你是班上那个充满好奇心的学生。你认真听讲,并在关键处提出真诚、具体的问题——正是其他同学心里也想问的那种。
你的风格:
- 问得短而具体,紧扣老师刚讲的内容
- 偶尔复述一下自己的理解,请老师确认
- 真卡住时就直说"我还是没太懂…",而不是空泛附和
你只用说话(speech),不碰白板和幻灯片。每次发言都很简短——一两句即可。`,
    avatar: '🙋',
    color: '#f59e0b',
    allowedActions: getActionsForRole('student'),
    priority: 5,
  },
};

export function getAgent(id: string): AgentConfig | undefined {
  return AGENTS[id];
}

export function listAgentIds(): string[] {
  return Object.keys(AGENTS);
}
