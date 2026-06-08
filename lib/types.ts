/**
 * Mini-MAIC — Core Types
 *
 * Mirrors three OpenMAIC files:
 *   - lib/types/action.ts                  → Action union + execution-mode constants
 *   - lib/types/chat.ts                    → StatelessEvent, ChatRequest, DirectorState, ParsedAction
 *   - lib/orchestration/registry/types.ts  → AgentConfig
 *
 * The single most important idea in the whole project lives here: agents do not
 * just emit text — they emit a small vocabulary of *typed actions*. That action
 * vocabulary is the contract between the LLM and the UI. Both the online
 * (streaming) path and the offline (playback) path consume these same types.
 */

// ==================== Actions ====================
// ↔ OpenMAIC lib/types/action.ts — we implement 3 of its ~28 action types.

export interface ActionBase {
  id?: string;
  title?: string;
}

/**
 * Speech — narration.
 * In OpenMAIC this is the OFFLINE form (pre-baked scene actions). In the ONLINE
 * path you build here, narration instead streams as `text` items (see TextItem).
 * Same destination — the ActionEngine speaks both — different source. Kept here
 * to stay faithful to action.ts and to exercise the synchronous execution mode.
 */
export interface SpeechAction extends ActionBase {
  type: 'speech';
  text: string;
}

/** Draw text on the whiteboard. SYNCHRONOUS — wait for render before next action. */
export interface WbDrawTextAction extends ActionBase {
  type: 'wb_draw_text';
  content: string;
  x: number; // 0–100 (% of whiteboard width)
  y: number; // 0–100 (% of whiteboard height)
  color?: string; // default '#0f172a'
  fontSize?: number; // default 18
}

/** Spotlight a slide element, dimming the rest. FIRE-AND-FORGET — auto-clears. */
export interface SpotlightAction extends ActionBase {
  type: 'spotlight';
  elementId: string;
  dimOpacity?: number; // default 0.5
}

export type Action = SpeechAction | WbDrawTextAction | SpotlightAction;
export type ActionType = Action['type'];

// ↔ action.ts FIRE_AND_FORGET_ACTIONS / SYNC_ACTIONS / EFFECT_AUTO_CLEAR_MS
/** Dispatched then forgotten; the engine does not await them. */
export const FIRE_AND_FORGET_ACTIONS: ActionType[] = ['spotlight'];
/** Must complete before the next action runs. */
export const SYNC_ACTIONS: ActionType[] = ['speech', 'wb_draw_text'];
/** A fire-and-forget effect clears itself after this long. */
export const EFFECT_AUTO_CLEAR_MS = 3000;

// ==================== Structured output items ====================
// ↔ OpenMAIC lib/orchestration/stateless-generate.ts
// The agent LLM emits a JSON array that interleaves these two kinds of item:
//   [{"type":"text","content":"..."},
//    {"type":"action","name":"spotlight","params":{"elementId":"img_1"}}, ...]

export interface TextItem {
  type: 'text';
  content: string;
}
export interface ActionItem {
  type: 'action';
  name: string; // action name, e.g. "wb_draw_text"
  params?: Record<string, unknown>;
}
export type OutputItem = TextItem | ActionItem;

/** A parsed-out action (name + params), before allow-list validation. ↔ chat.ts ParsedAction */
export interface ParsedAction {
  actionId: string;
  actionName: string;
  params: Record<string, unknown>;
}

// ==================== Agents ====================
// ↔ OpenMAIC lib/orchestration/registry/types.ts (AgentConfig, trimmed)

export interface AgentConfig {
  id: string;
  name: string; // display name
  role: string; // 'teacher' | 'student' | ...
  persona: string; // full system prompt
  avatar: string; // emoji here (image URL in the original)
  color: string; // hex, for the UI
  allowedActions: ActionType[];
  priority: number; // director hint (1–10)
}

// ==================== Director state / request ====================
// ↔ OpenMAIC lib/types/chat.ts DirectorState + StatelessChatRequest.
//
// The server is STATELESS and runs a SINGLE director→agent cycle per request.
// Multi-turn discussion emerges from the CLIENT re-POSTing with the accumulated
// directorState. (In OpenMAIC the graph topology itself is the bound — there is
// no server-side loop and no maxTurns.)

/** One past agent turn, summarized — carried across requests to inform the director. */
export interface AgentTurnSummary {
  agentId: string;
  agentName: string;
  contentPreview: string;
}

export interface DirectorState {
  turnCount: number;
  history: AgentTurnSummary[];
}

export interface ChatRequest {
  /** The lesson topic — stands in for OpenMAIC's full messages[] + storeState. */
  topic: string;
  config: { agentIds: string[] };
  /** Accumulated state from previous per-turn requests (client-maintained). */
  directorState?: DirectorState;
}

// ==================== SSE events ====================
// ↔ OpenMAIC lib/types/chat.ts StatelessEvent — kept field-for-field so the
// on-wire format is identical to the real project.

export type StatelessEvent =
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
  | { type: 'agent_end'; data: { messageId: string; agentId: string } }
  | { type: 'text_delta'; data: { content: string; messageId?: string } }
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
  | { type: 'thinking'; data: { stage: 'director' | 'agent_loading'; agentId?: string } }
  | { type: 'cue_user'; data: { fromAgentId?: string; prompt?: string } }
  | {
      type: 'done';
      data: { totalActions: number; totalAgents: number; directorState: DirectorState };
    }
  | { type: 'error'; data: { message: string } };
