/**
 * Mini-MAIC — 智能体注册表
 * ↔ OpenMAIC lib/orchestration/registry/store.ts (DEFAULT_AGENTS)
 *   + lib/orchestration/registry/types.ts (ROLE_ACTIONS)
 *
 * ## 职责
 *   定义课堂中有哪些智能体、各自 persona、可用动作、导演优先级。
 *
 * ## 与 OpenMAIC 的差异
 *   - 原版用 Zustand store 持久化，支持 per-request `agentConfigOverrides`
 *   - 此处用模块级常量 `AGENTS`，足够演示核心编排逻辑
 *
 * ## 扩展方式
 *   在 `AGENTS` 中新增条目，并在 app/page.tsx 的 `AGENT_IDS` 里引用其 id。
 */

import type { AgentConfig, ActionType } from './types';

/**
 * 角色 → 允许的动作列表。
 * teacher 可驱动白板与聚光灯；student 只能 speech（在线路径表现为 text 项）。
 */
export const ROLE_ACTIONS: Record<string, ActionType[]> = {
  teacher: ['speech', 'wb_draw_text', 'spotlight', 'laser', 'show_slide'],
  student: ['speech'],
};

/**
 * 根据角色名返回允许的动作列表。
 *
 * @param role - 角色键，如 'teacher' / 'student'
 * @returns 该角色可用的 ActionType 数组；未知角色默认 ['speech']
 */
export function getActionsForRole(role: string): ActionType[] {
  return ROLE_ACTIONS[role] ?? ['speech'];
}

/**
 * 内置智能体配置。
 *
 * | id      | 角色    | priority | 说明                          |
 * |---------|---------|----------|-------------------------------|
 * | teacher | 主讲    | 10       | 开场 fast-path 时优先发言     |
 * | student | 学生    | 5        | 多轮时由导演 LLM 调度         |
 */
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
- 当某个幻灯片元素重要时,**必须先** spotlight 再讲解(spotlight 在 text 之前)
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

/**
 * 按 id 查找已注册智能体配置。
 *
 * @param id - 智能体唯一标识，如 'teacher'
 * @returns AgentConfig 或 undefined（id 不存在时）
 */
export function getAgent(id: string): AgentConfig | undefined {
  return AGENTS[id];
}

/**
 * 返回所有已注册智能体 id 列表。
 *
 * 用于调试、UI 下拉选择或校验 agentIds 配置。
 *
 * @returns AGENTS 对象的全部 key，顺序不保证
 */
export function listAgentIds(): string[] {
  return Object.keys(AGENTS);
}
