/**
 * Mini-MAIC — Incremental Structured-Output Parser
 * ↔ OpenMAIC lib/orchestration/stateless-generate.ts (parseStructuredChunk + partial-json)
 *
 * The agent streams a JSON array of {type:"text"} and {type:"action"} items. We
 * can't wait for the whole array — we want to emit narration and actions the
 * instant each is complete, preserving their interleaved order. `partial-json`
 * parses an *incomplete* JSON string into the best value it can, so on every chunk
 * we re-parse the growing buffer and emit whatever just became complete.
 *
 * Documented divergences from the original: the real parser also falls back to
 * `jsonrepair` on malformed output and tracks segment indices more elaborately.
 * We keep the essential idea — incremental emit + interleave order — minimal.
 */

import { parse as parsePartial, Allow } from 'partial-json';
import type { ParsedAction } from './types';

export interface ParserState {
  buffer: string;
  jsonStarted: boolean;
  /** Number of array items fully emitted so far. */
  emittedItems: number;
  /** Chars of the trailing (still-streaming) text item already emitted. */
  emittedTextLen: number;
  isDone: boolean;
}

export function createParserState(): ParserState {
  return { buffer: '', jsonStarted: false, emittedItems: 0, emittedTextLen: 0, isDone: false };
}

/** A newly-emitted segment, in original order. */
export type OrderedEntry =
  | { type: 'text'; text: string }
  | { type: 'action'; action: ParsedAction };

export interface ParseResult {
  ordered: OrderedEntry[];
  isDone: boolean;
}

let _actionSeq = 0;
function nextActionId(): string {
  return `act-${Date.now()}-${_actionSeq++}`;
}

function stripFences(s: string): string {
  return s.replace(/```json/gi, '').replace(/```/g, '');
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function _parse(state: ParserState, forceComplete: boolean): ParseResult {
  const ordered: OrderedEntry[] = [];

  // Skip any prefix before the opening '[' (```json fences, stray prose, …).
  if (!state.jsonStarted) {
    const cleaned = stripFences(state.buffer);
    const idx = cleaned.indexOf('[');
    if (idx === -1) return { ordered, isDone: false };
    state.buffer = cleaned.slice(idx);
    state.jsonStarted = true;
  }

  const trimmed = stripFences(state.buffer).trimEnd();
  const arrayClosed = forceComplete || trimmed.endsWith(']');

  let arr: unknown;
  try {
    arr = parsePartial(trimmed, Allow.ALL);
  } catch {
    return { ordered, isDone: state.isDone };
  }
  if (!Array.isArray(arr)) return { ordered, isDone: false };

  for (let i = state.emittedItems; i < arr.length; i++) {
    const item = arr[i];
    const isLast = i === arr.length - 1;
    // The last array element is "in flight" until the array closes; everything
    // before it is guaranteed complete.
    const complete = !isLast || arrayClosed;

    if (!isObj(item)) {
      if (complete) state.emittedItems = i + 1;
      continue;
    }

    if (item.type === 'text') {
      const content = typeof item.content === 'string' ? item.content : '';
      const delta = content.slice(state.emittedTextLen); // stream only the new suffix
      if (delta) ordered.push({ type: 'text', text: delta });
      if (complete) {
        state.emittedItems = i + 1;
        state.emittedTextLen = 0;
      } else {
        state.emittedTextLen = content.length;
      }
    } else if (item.type === 'action') {
      // Never emit a half-parsed action — its params may still be incomplete.
      if (!complete || typeof item.name !== 'string') break;
      ordered.push({
        type: 'action',
        action: {
          actionId: nextActionId(),
          actionName: item.name,
          params: isObj(item.params) ? item.params : {},
        },
      });
      state.emittedItems = i + 1;
    } else if (complete) {
      state.emittedItems = i + 1; // unknown item kind — skip past it
    }
  }

  if (arrayClosed) state.isDone = true;
  return { ordered, isDone: state.isDone };
}

/** Feed a streamed chunk; returns newly-complete segments in order. */
export function parseChunk(chunk: string, state: ParserState): ParseResult {
  state.buffer += chunk;
  return _parse(state, false);
}

/** Call once the stream ends to flush any trailing item. */
export function finalize(state: ParserState): ParseResult {
  return _parse(state, true);
}
