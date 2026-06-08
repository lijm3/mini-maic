/**
 * Mini-MAIC — Orchestrator (hand-rolled director loop)
 * ↔ OpenMAIC lib/orchestration/director-graph.ts (directorNode + agentGenerateNode)
 *   + lib/orchestration/stateless-generate.ts (the async-generator the SSE route consumes).
 *
 * In OpenMAIC this is a LangGraph StateGraph:
 *     START → director ──(end)──→ END
 *               └─(next)→ agent_generate ──→ END
 * Each request runs exactly ONE director→agent cycle; the CLIENT serializes
 * requests to drive a multi-turn discussion. We reproduce that contract by hand so
 * the control flow is fully visible — no graph library.
 * (Growth exercise: swap this for a real @langchain/langgraph StateGraph.)
 */

import type { ChatRequest, StatelessEvent, AgentTurnSummary, DirectorState } from './types';
import { getAgent } from './agents';
import { streamLLM, callLLM } from './llm';
import {
  buildAgentSystemPrompt,
  buildAgentUserPrompt,
  buildDirectorPrompt,
  parseDirectorDecision,
} from './prompts';
import { createParserState, parseChunk, finalize, type OrderedEntry } from './parser';

/**
 * Pick the next speaker. Single-agent = pure code (no LLM); multi-agent = LLM
 * director, with a code fast-path that lets the highest-priority agent open.
 * ↔ director-graph.ts directorNode.
 */
async function decideNextSpeaker(
  req: ChatRequest,
  state: DirectorState,
  signal?: AbortSignal,
): Promise<{ agentId: string | null; toUser: boolean; shouldEnd: boolean }> {
  const ids = req.config.agentIds;

  // ── Single agent: pure code, zero LLM calls ──
  if (ids.length <= 1) {
    if (state.turnCount === 0) return { agentId: ids[0] ?? null, toUser: false, shouldEnd: false };
    return { agentId: null, toUser: true, shouldEnd: false }; // cue user for a follow-up
  }

  // ── First-turn fast-path: highest-priority agent (the teacher) opens ──
  if (state.turnCount === 0) {
    const opener = ids
      .map(getAgent)
      .filter((a): a is NonNullable<typeof a> => !!a)
      .sort((a, b) => b.priority - a.priority)[0];
    if (opener) return { agentId: opener.id, toUser: false, shouldEnd: false };
  }

  // ── Multi agent: LLM decides next speaker / USER / END ──
  const agents = ids.map(getAgent).filter((a): a is NonNullable<typeof a> => !!a);
  if (agents.length === 0) return { agentId: null, toUser: false, shouldEnd: true };

  const prompt = buildDirectorPrompt(agents, req.topic, state.history, state.turnCount);
  const text = await callLLM({ system: prompt, prompt: '决定下一个该谁发言。', signal });
  const decision = parseDirectorDecision(text);

  if (decision.shouldEnd) return { agentId: null, toUser: false, shouldEnd: true };
  if (decision.toUser) return { agentId: null, toUser: true, shouldEnd: false };
  // Guard: director named an unknown agent → end gracefully.
  if (!decision.nextAgentId || !agents.some((a) => a.id === decision.nextAgentId)) {
    return { agentId: null, toUser: false, shouldEnd: true };
  }
  return { agentId: decision.nextAgentId, toUser: false, shouldEnd: false };
}

/** Run ONE director→agent cycle, streaming events. ↔ the compiled graph's .stream(). */
export async function* orchestrate(
  req: ChatRequest,
  signal?: AbortSignal,
): AsyncGenerator<StatelessEvent> {
  const state: DirectorState = req.directorState ?? { turnCount: 0, history: [] };

  // ── Director node ──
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

  // ── Agent-generate node ──  ↔ director-graph.ts runAgentGeneration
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

  const system = buildAgentSystemPrompt(agent, req.topic);
  const userPrompt = buildAgentUserPrompt(req.topic, state.history);
  const allowed = agent.allowedActions as string[];

  const ps = createParserState();
  let fullText = '';
  let actionCount = 0;

  // Turn parsed segments into SSE events (and tally state). A sync generator we
  // delegate to with `yield*` — keeps the stream loop tidy.
  function* toEvents(entries: OrderedEntry[]): Generator<StatelessEvent> {
    for (const e of entries) {
      if (e.type === 'text') {
        fullText += e.text;
        yield { type: 'text_delta', data: { content: e.text, messageId } };
      } else {
        if (!allowed.includes(e.action.actionName)) continue; // defense-in-depth allow-list
        actionCount++;
        yield { type: 'action', data: { ...e.action, agentId: agent!.id, messageId } };
      }
    }
  }

  try {
    const result = streamLLM({ system, prompt: userPrompt, signal });
    for await (const chunk of result.textStream) {
      if (signal?.aborted) break;
      yield* toEvents(parseChunk(chunk, ps).ordered);
    }
    yield* toEvents(finalize(ps).ordered); // flush any trailing item
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    yield { type: 'error', data: { message: err instanceof Error ? err.message : String(err) } };
  }

  yield { type: 'agent_end', data: { messageId, agentId: agent.id } };

  // ── Hand the updated state back so the client can drive the next turn ──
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

function doneEvent(actionCount: number, directorState: DirectorState): StatelessEvent {
  return { type: 'done', data: { totalActions: actionCount, totalAgents: 1, directorState } };
}
