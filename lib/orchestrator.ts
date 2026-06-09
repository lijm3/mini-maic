/**
 * Mini-MAIC — 编排器（手写导演循环）
 * ↔ OpenMAIC lib/orchestration/director-graph.ts
 *   + lib/orchestration/stateless-generate.ts
 *
 * ## OpenMAIC 中的对应结构（LangGraph）
 *     START → director ──(end)──→ END
 *               └─(next)→ agent_generate ──→ END
 *
 * ## Mini-MAIC 实现
 *   无 LangGraph，用 async generator 手写同等控制流，便于阅读学习。
 *
 * ## 无状态契约
 *   每次 `orchestrate()` 只执行**一轮** director→agent；
 *   客户端用返回的 `directorState` 再次请求以推进多轮（见 app/page.tsx）。
 *
 * ## 产出
 *   `AsyncGenerator<StatelessEvent>` — route.ts 将其转为 SSE 帧。
 */

import type { ChatRequest, StatelessEvent, AgentTurnSummary, DirectorState } from './types';
import { getAgent } from './agents';
import { streamLLM, callLLM } from './llm';
import {
  buildAgentSystemPrompt,
  buildAgentUserPrompt,
  buildDirectorPrompt,
  parseDirectorDecision,
} from './agent-prompts';
import { createParserState, parseChunk, finalize, type OrderedEntry } from './parser';

/** 导演决策的内部表示（decideNextSpeaker 返回值）。 */
type SpeakerDecision = {
  agentId: string | null;
  toUser: boolean;
  shouldEnd: boolean;
};

/**
 * 决定下一轮谁发言。
 * ↔ OpenMAIC director-graph.ts directorNode
 *
 * 分支策略：
 *   1. 单智能体 — 纯代码，不调 LLM
 *      - turn 0 → 该 agent 发言
 *      - turn ≥1 → cue_user
 *   2. 多智能体 + turn 0 — fast-path：priority 最高者开场（通常是 teacher）
 *   3. 多智能体 + turn ≥1 — callLLM 导演，解析 JSON 决策 USER / END / agentId
 *
 * @param req - 含 topic、agentIds、directorState 等的课堂请求
 * @param state - 当前导演累积状态（轮次与历史摘要）
 * @param signal - 可选 AbortSignal，客户端断开时取消 LLM 调用
 * @returns 下一轮发言决策：agentId / cue_user / 结束
 */
async function decideNextSpeaker(
  req: ChatRequest,
  state: DirectorState,
  signal?: AbortSignal,
): Promise<SpeakerDecision> {
  const ids = req.config.agentIds;

  // ── 单智能体：零 LLM 开销 ──
  if (ids.length <= 1) {
    if (state.turnCount === 0) return { agentId: ids[0] ?? null, toUser: false, shouldEnd: false };
    return { agentId: null, toUser: true, shouldEnd: false };
  }

  // ── 多智能体首轮：最高 priority 开场 ──
  if (state.turnCount === 0) {
    const opener = ids
      .map(getAgent)
      .filter((a): a is NonNullable<typeof a> => !!a)
      .sort((a, b) => b.priority - a.priority)[0];
    if (opener) return { agentId: opener.id, toUser: false, shouldEnd: false };
  }

  // ── 多智能体后续轮：LLM 导演 ──
  const agents = ids.map(getAgent).filter((a): a is NonNullable<typeof a> => !!a);
  if (agents.length === 0) return { agentId: null, toUser: false, shouldEnd: true };

  const prompt = buildDirectorPrompt(agents, {
    topic: req.topic,
    history: state.history,
    turnCount: state.turnCount,
    wbElementCount: req.wbElementCount,
    discussionContext: req.discussionContext,
  });
  const text = await callLLM({ system: prompt, prompt: 'Decide who speaks next. Output JSON only.', signal });
  const decision = parseDirectorDecision(text);

  if (decision.shouldEnd) return { agentId: null, toUser: false, shouldEnd: true };
  if (decision.toUser) return { agentId: null, toUser: true, shouldEnd: false };
  // 导演 hallucinate 了未知 agentId → 优雅结束
  if (!decision.nextAgentId || !agents.some((a) => a.id === decision.nextAgentId)) {
    return { agentId: null, toUser: false, shouldEnd: true };
  }
  return { agentId: decision.nextAgentId, toUser: false, shouldEnd: false };
}

/**
 * 执行一轮完整的 director → agent 流程，逐步 yield StatelessEvent。
 * ↔ OpenMAIC compiled graph 的 .stream()
 *
 * 单轮产出事件序列：
 *   thinking → (cue_user | agent_start → text_delta 与 action → agent_end) → done
 *
 * done 事件携带更新后的 directorState，客户端据此决定是否发起下一轮 POST。
 *
 * @param req - POST /api/chat 解析后的请求体
 * @param signal - 可选 AbortSignal；abort 时中断 LLM 流并停止 yield
 * @yields StatelessEvent — route.ts 将其序列化为 SSE data 帧
 */
export async function* orchestrate(
  req: ChatRequest,
  signal?: AbortSignal,
): AsyncGenerator<StatelessEvent> {
  const state: DirectorState = req.directorState ?? { turnCount: 0, history: [] };

  // ═══════════════════════════════════════
  // 阶段 A：导演节点
  // ═══════════════════════════════════════
  yield { type: 'thinking', data: { stage: 'director' } };
  const decision = await decideNextSpeaker(req, state, signal);

  if (decision.shouldEnd) {
    yield doneEvent(0, state);
    return;
  }
  if (decision.toUser || !decision.agentId) {
    yield { type: 'cue_user', data: {} };
    yield doneEvent(0, state);
    return;
  }

  const agent = getAgent(decision.agentId);
  if (!agent) {
    yield { type: 'error', data: { message: `Unknown agent: ${decision.agentId}` } };
    yield doneEvent(0, state);
    return;
  }

  // ═══════════════════════════════════════
  // 阶段 B：智能体生成节点
  // ═══════════════════════════════════════
  const messageId = `msg-${agent.id}-${Date.now()}`;
  yield { type: 'thinking', data: { stage: 'agent_loading', agentId: agent.id } };
  yield {
    type: 'agent_start',
    data: {
      messageId,
      agentId: agent.id,
      agentName: agent.name,
      agentAvatar: agent.avatar,
      agentColor: agent.color,
    },
  };

  const system = buildAgentSystemPrompt(agent, {
    topic: req.topic,
    slides: req.slides,
    currentSlideIndex: req.currentSlideIndex ?? 0,
    languageDirective: req.languageDirective,
    wbElementCount: req.wbElementCount,
    roundHistory: state.history,
    discussionContext: req.discussionContext
      ? { topic: req.discussionContext.topic, prompt: req.discussionContext.prompt }
      : undefined,
  });
  const userPrompt = buildAgentUserPrompt(
    req.topic,
    state.history,
    req.slides,
    req.currentSlideIndex ?? 0,
  );
  const allowed = agent.allowedActions as string[];
  const agentId = agent.id;

  const ps = createParserState();
  let fullText = '';
  let actionCount = 0;

  /**
   * 将 parser 产出的 OrderedEntry 转为 SSE 事件。
   *
   * - text 项 → text_delta，并累加到 fullText（供 history 摘要）
   * - action 项 → 经 allowedActions 过滤后 emit action 事件
   *
   * 使用 sync generator + yield* 保持主循环简洁。
   *
   * @param entries - 单次 parseChunk / finalize 产出的有序条目
   * @yields text_delta 或 action 事件
   */
  function* toEvents(entries: OrderedEntry[]): Generator<StatelessEvent> {
    for (const e of entries) {
      if (e.type === 'text') {
        fullText += e.text;
        yield { type: 'text_delta', data: { content: e.text, messageId } };
      } else {
        // 纵深防御：即使模型输出了不允许的动作也丢弃
        if (!allowed.includes(e.action.actionName)) {
          console.warn('[orchestrator] dropped disallowed action', {
            agentId,
            actionName: e.action.actionName,
            allowed,
          });
          continue;
        }
        actionCount++;
        yield { type: 'action', data: { ...e.action, agentId: agent!.id, messageId } };
      }
    }
  }

  try {
    const result = streamLLM({ system, prompt: userPrompt, signal });
    for await (const chunk of result.textStream) {
      if (signal?.aborted) break;
      console.log('[orchestrator] agent raw chunk', {
        agentId: agent.id,
        chars: chunk.length,
        preview: chunk.replace(/\s+/g, ' ').slice(0, 800),
      });
      const parsed = parseChunk(chunk, ps);
      console.log('[orchestrator] parsed chunk', {
        agentId: agent.id,
        entries: parsed.ordered.length,
        isDone: parsed.isDone,
        emittedItems: ps.emittedItems,
      });
      yield* toEvents(parsed.ordered);
    }
    // stream 结束，flush 尾部
    const flushed = finalize(ps);
    console.log('[orchestrator] finalized parse', {
      agentId: agent.id,
      entries: flushed.ordered.length,
      isDone: flushed.isDone,
      emittedItems: ps.emittedItems,
    });
    yield* toEvents(flushed.ordered);
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    yield { type: 'error', data: { message: err instanceof Error ? err.message : String(err) } };
  }

  yield { type: 'agent_end', data: { messageId, agentId: agent.id } };
  console.log('[orchestrator] agent complete', {
    agentId: agent.id,
    textChars: fullText.length,
    actionCount,
  });

  // ═══════════════════════════════════════
  // 阶段 C：更新 directorState 供客户端下一轮使用
  // ═══════════════════════════════════════
  const summary: AgentTurnSummary = {
    agentId: agent.id,
    agentName: agent.name,
    contentPreview: fullText.slice(0, 300),
  };
  const nextState: DirectorState = {
    turnCount: state.turnCount + 1,
    history: [...state.history, summary],
  };
  yield doneEvent(actionCount, nextState);
}

/**
 * 构造 done 事件，携带本轮 action 计数与更新后的导演状态。
 *
 * @param actionCount - 本轮已 emit 的 action 数量
 * @param directorState - 供客户端下一轮 POST 带回的状态快照
 * @returns type 为 'done' 的 StatelessEvent
 */
function doneEvent(actionCount: number, directorState: DirectorState): StatelessEvent {
  return { type: 'done', data: { totalActions: actionCount, totalAgents: 1, directorState } };
}
