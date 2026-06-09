/**
 * Mini-MAIC — 核心类型定义
 *
 * 合并自 OpenMAIC 三处类型源：
 *   - lib/types/action.ts        → Action 联合类型 + 执行模式常量
 *   - lib/types/chat.ts          → StatelessEvent, ChatRequest, DirectorState
 *   - lib/orchestration/registry/types.ts → AgentConfig
 *
 * ## 项目最重要的概念
 *   智能体不仅输出文本，还输出一小套**类型化动作 (typed actions)**。
 *   这套动作词汇表是 LLM 与 UI 之间的契约；
 *   在线 SSE 流与离线回放消费相同的类型（OpenMAIC 设计）。
 *
 * ## 文件结构
 *   1. Actions — 三种已实现的动作 + 执行模式常量
 *   2. Structured Output — LLM JSON 数组中的 text / action 项
 *   3. Agents — 智能体配置
 *   4. Director — 无状态多轮所需的请求/状态类型
 *   5. SSE Events — 服务端 → 客户端的 wire format
 */

// =============================================================================
// §1 Actions — 已实现 3 种，OpenMAIC 约有 28 种
// =============================================================================

/** 所有动作的公共可选字段。 */
export interface ActionBase {
  id?: string;
  title?: string;
}

/**
 * 语音旁白（离线/预烘焙场景用）。
 *
 * 在线路径中，旁白以 OutputItem 的 `text` 项流式到达，
 * 不经 speech action；但类型保留以对齐 OpenMAIC action.ts。
 */
export interface SpeechAction extends ActionBase {
  type: 'speech';
  text: string;
}

/**
 * 在白板画布上绘制文字。
 * 执行模式：SYNCHRONOUS — 须等渲染完成再执行下一动作。
 *
 * 坐标系：1000×563 像素，见 lib/whiteboard.ts
 */
export interface WbDrawTextAction extends ActionBase {
  type: 'wb_draw_text';
  content: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  color?: string;
  fontSize?: number;
}

/**
 * 聚光灯：高亮 slide 上某个 elementId，其余元素变暗。
 * 执行模式：FIRE-AND-FORGET — 派发后立即返回，EFFECT_AUTO_CLEAR_MS 后自动清除。
 */
export interface SpotlightAction extends ActionBase {
  type: 'spotlight';
  elementId: string;
  dimOpacity?: number;
}

/** 激光笔：轻量指向 slide 元素。火后即忘。 */
export interface LaserAction extends ActionBase {
  type: 'laser';
  elementId: string;
  color?: string;
}

/**
 * 切换到指定编号的幻灯片（每个知识点一页）。
 * 执行模式：SYNCHRONOUS — 客户端切页并清空当前白板。
 */
export interface ShowSlideAction extends ActionBase {
  type: 'show_slide';
  index: number;
}

/** 已实现动作的联合类型。 */
export type Action = SpeechAction | WbDrawTextAction | SpotlightAction | LaserAction | ShowSlideAction;

/** 动作名联合类型，如 'wb_draw_text' | 'spotlight' | 'speech'。 */
export type ActionType = Action['type'];

// ── 执行模式分类（与 OpenMAIC action.ts 一致）──

/**
 * 火后即忘动作列表：engine 不 await，效果靠定时器自行清除。
 * 用于 action-engine 判断执行模式，与 OpenMAIC action.ts 分类一致。
 */
export const FIRE_AND_FORGET_ACTIONS: ActionType[] = ['spotlight', 'laser'];

/**
 * 同步动作列表：必须完成后再处理队列中下一个动作。
 * speech 等待 TTS pacing；wb_draw_text 等待淡入；show_slide 等待切页动画。
 */
export const SYNC_ACTIONS: ActionType[] = ['speech', 'wb_draw_text', 'show_slide'];

/**
 * 火后即忘效果（聚光灯、激光笔）的自动清除时长（毫秒）。
 * laser 动作在 executeAction 内 await 此时长后调用 clearLaser。
 */
export const EFFECT_AUTO_CLEAR_MS = 3000;

// =============================================================================
// §2 Structured Output — 智能体 LLM 输出的 JSON 数组元素
// =============================================================================

/**
 * 旁白文本项 — 在线路径的主要输出形式。
 * @example {"type":"text","content":"同学们好，今天我们来学勾股定理"}
 */
export interface TextItem {
  type: 'text';
  content: string;
}

/**
 * 动作项 — 模型在 JSON 数组中内联输出的动作。
 * @example {"type":"action","name":"spotlight","params":{"elementId":"title"}}
 */
export interface ActionItem {
  type: 'action';
  name: string;
  params?: Record<string, unknown>;
}

/** LLM JSON 数组中的元素联合类型。 */
export type OutputItem = TextItem | ActionItem;

/**
 * parser 从 ActionItem 解析出的中间结构。
 * orchestrator 会校验 actionName 是否在 agent allowedActions 内。
 */
export interface ParsedAction {
  actionId: string;
  actionName: string;
  params: Record<string, unknown>;
}

// =============================================================================
// §3 Agents — 智能体配置
// =============================================================================

/**
 * 单个智能体的完整配置。
 * ↔ OpenMAIC registry/types.ts AgentConfig（精简版）
 */
export interface AgentConfig {
  /** 唯一标识，如 'teacher' / 'student'。 */
  id: string;
  /** UI 显示名。 */
  name: string;
  /** 角色键，映射到 ROLE_ACTIONS，如 'teacher'。 */
  role: string;
  /** 完整 persona，作为 buildAgentSystemPrompt 的主体。 */
  persona: string;
  /** 头像（Mini-MAIC 用 emoji；OpenMAIC 可用图片 URL）。 */
  avatar: string;
  /** UI 主题色 hex。 */
  color: string;
  /** 该 agent 允许输出的 action 类型（orchestrator allow-list）。 */
  allowedActions: ActionType[];
  /** 导演 fast-path 优先级，越大越优先开场。 */
  priority: number;
}

// =============================================================================
// §4 Director — 无状态多轮请求/状态
// =============================================================================

/**
 * 单条历史发言摘要 — 跨请求携带，供导演 LLM 参考。
 * contentPreview 截断至 300 字以控制 prompt 长度。
 */
export interface AgentTurnSummary {
  agentId: string;
  agentName: string;
  contentPreview: string;
}

/**
 * 导演累积状态 — **由客户端维护**，每次 POST 带回。
 *
 * 服务端无 session：每轮 orchestrate 读入 directorState，
 * 在 done 事件中返回更新后的副本。
 */
export interface DirectorState {
  /** 已完成的 agent 发言轮数。 */
  turnCount: number;
  /** 按时间顺序的发言摘要列表。 */
  history: AgentTurnSummary[];
}

/**
 * POST /api/chat 的请求体。
 *
 * topic 在 Mini-MAIC 中替代 OpenMAIC 的 messages[] + storeState 简化输入。
 */
export interface ChatRequest {
  topic: string;
  config: { agentIds: string[] };
  directorState?: DirectorState;
  /** OpenMAIC 风格 PPT 幻灯片（Stage2 生成后每轮带回）。 */
  slides?: import('./ppt/types').CourseSlide[];
  /** 当前幻灯片下标，从 0 开始。 */
  currentSlideIndex?: number;
  /** Stage1 推断的授课语言指令。 */
  languageDirective?: string;
  /** 讨论模式上下文（script discussion 或课堂互动）。 */
  discussionContext?: { topic: string; prompt?: string; triggerAgentId?: string };
  /** 当前白板叠层元素数量（导演路由参考）。 */
  wbElementCount?: number;
}

// =============================================================================
// §5 SSE Events — 服务端 → 客户端 wire format
// =============================================================================

/**
 * 无状态 SSE 事件联合类型。
 * 字段设计与 OpenMAIC lib/types/chat.ts StatelessEvent 保持一致，
 * 便于对照学习 wire protocol。
 *
 * 事件流典型顺序（一轮 agent 发言）：
 *   thinking(director) → thinking(agent_loading) → agent_start
 *   → text_delta* → action* → agent_end → done
 */
export type StatelessEvent =
  /** 智能体开始发言 — 客户端创建新对话气泡。 */
  | {
      type: 'agent_start';
      data: {
        messageId: string;
        agentId: string;
        agentName: string;
        agentAvatar?: string;
        agentColor?: string;
      };
    }
  /** 智能体结束发言 — 客户端 flush 剩余旁白。 */
  | { type: 'agent_end'; data: { messageId: string; agentId: string } }
  /** 旁白增量 — 客户端追加到对应气泡并缓存待朗读文本。 */
  | { type: 'text_delta'; data: { content: string; messageId?: string } }
  /** 动作 — 客户端 await executeAction 后更新 UI。 */
  | {
      type: 'action';
      data: {
        actionId: string;
        actionName: string;
        params: Record<string, unknown>;
        agentId: string;
        messageId?: string;
      };
    }
  /** 思考中 — 客户端更新 status 行（导演 / 加载 agent）。 */
  | { type: 'thinking'; data: { stage: 'director' | 'agent_loading'; agentId?: string } }
  /** 话筒交给用户 — 客户端暂停自动循环。 */
  | { type: 'cue_user'; data: { fromAgentId?: string; prompt?: string } }
  /**
   * 本轮结束 — 客户端保存 directorState 并决定是否发起下一轮 POST。
   * totalActions：本轮 emit 的 action 数量。
   */
  | {
      type: 'done';
      data: { totalActions: number; totalAgents: number; directorState: DirectorState };
    }
  /** 错误 — 客户端展示 message 并停止/抛错。 */
  | { type: 'error'; data: { message: string } };
