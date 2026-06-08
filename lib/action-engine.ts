/**
 * Mini-MAIC — Action Engine (client-side execution layer)
 * ↔ OpenMAIC lib/action/engine.ts
 *
 * The single place that turns a parsed action into a UI effect. Two modes,
 * classified by the constants in lib/types.ts exactly as the real project does:
 *  - SYNCHRONOUS  (speech, wb_draw_text): await completion before the next action.
 *  - FIRE-AND-FORGET (spotlight): dispatch, return immediately, auto-clear after
 *    EFFECT_AUTO_CLEAR_MS.
 * The same engine serves the online stream (here) and offline playback (in OpenMAIC).
 */

import { EFFECT_AUTO_CLEAR_MS, FIRE_AND_FORGET_ACTIONS } from './types';
import type { ParsedAction } from './types';

/** UI hooks the engine drives; the page wires these to React state. */
export interface ActionHandlers {
  drawText: (p: {
    content: string;
    x: number;
    y: number;
    color?: string;
    fontSize?: number;
  }) => void;
  spotlight: (elementId: string, dimOpacity: number) => void;
  clearSpotlight: () => void;
  /** Speak narration (synchronous). Resolves when "done speaking". */
  speak: (text: string) => Promise<void>;
}

const num = (v: unknown, d: number): number => (typeof v === 'number' && isFinite(v) ? v : d);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);

export function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Execute one action. Awaiting this is how the caller gets synchronous pacing;
 * fire-and-forget actions resolve immediately (their effect lives on a timer).
 * ↔ engine.ts dispatch + the FIRE_AND_FORGET / SYNC split.
 */
export async function executeAction(action: ParsedAction, h: ActionHandlers): Promise<void> {
  const { actionName: name, params } = action;

  // ── Fire-and-forget ──
  if ((FIRE_AND_FORGET_ACTIONS as string[]).includes(name)) {
    if (name === 'spotlight') {
      h.spotlight(str(params.elementId), num(params.dimOpacity, 0.5));
      setTimeout(() => h.clearSpotlight(), EFFECT_AUTO_CLEAR_MS);
    }
    return; // NOT awaited — that is the whole point of fire-and-forget
  }

  // ── Synchronous ──
  switch (name) {
    case 'speech':
      await h.speak(str(params.text));
      return;
    case 'wb_draw_text':
      h.drawText({
        content: str(params.content),
        x: num(params.x, 10),
        y: num(params.y, 10),
        color: str(params.color, '#0f172a') || undefined,
        fontSize: num(params.fontSize, 18),
      });
      await delay(450); // let the render/animation land before the next action
      return;
    default:
      return; // unknown action — ignore (server already applied the allow-list)
  }
}

/**
 * Browser TTS via the Web Speech API. Pacing is driven by an estimated
 * reading-time so playback feels right even when speech is blocked/silent
 * (browsers often gate audio until the first user gesture). Speech is fired in
 * the background; we await the reading-time estimate.
 * ↔ OpenMAIC routes speech to a real multi-provider TTS service (lib/audio/*).
 */
export function speakViaBrowser(text: string): Promise<void> {
  const clean = text.trim();
  if (!clean) return Promise.resolve();
  const estMs = Math.min(8000, Math.max(900, clean.length * 70));

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = /[一-鿿]/.test(clean) ? 'zh-CN' : 'en-US';
      window.speechSynthesis.speak(u);
    } catch {
      /* ignore — fall back to timed pacing below */
    }
  }
  return delay(estMs);
}
