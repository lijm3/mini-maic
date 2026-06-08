'use client';

/**
 * Mini-MAIC — Player UI (the "classroom")
 * ↔ OpenMAIC components/stage/* (the stage) + lib/playback/engine.ts (the consumer
 *    that replays actions) — collapsed into one page.
 *
 * Responsibilities:
 *  1. POST /api/chat and read the SSE stream of StatelessEvents.
 *  2. Display narration live (text_delta) as chat bubbles.
 *  3. PACE playback through the action engine: speak buffered narration, then run
 *     each action (synchronous ones awaited, spotlight fire-and-forget).
 *  4. Drive the multi-turn discussion by re-POSTing with the returned directorState
 *     until the director ends or cues the user — this is OpenMAIC's "stateless
 *     server, client-driven loop" contract (Phase 5).
 */

import { useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { DirectorState, StatelessEvent } from '@/lib/types';
import { executeAction, speakViaBrowser, type ActionHandlers } from '@/lib/action-engine';

interface Bubble {
  id: string;
  name: string;
  color?: string;
  avatar?: string;
  text: string;
}
interface WbText {
  id: string;
  content: string;
  x: number;
  y: number;
  color?: string;
  fontSize?: number;
}

const AGENT_IDS = ['teacher', 'student'];
const MAX_TURNS = 8; // safety bound (the director usually ends earlier)

export default function Home() {
  const [topic, setTopic] = useState('勾股定理');
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('输入主题,点击「开始上课」。');
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [wbTexts, setWbTexts] = useState<WbText[]>([]);
  const [spotlight, setSpotlight] = useState<{ elementId: string; dim: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // ── Action-engine handlers, wired to React state (functional updates → no stale closures) ──
  const handlers: ActionHandlers = {
    drawText: (p) =>
      setWbTexts((cur) => [...cur, { id: `wb-${cur.length}-${p.x}-${p.y}`, ...p }]),
    spotlight: (elementId, dim) => setSpotlight({ elementId, dim }),
    clearSpotlight: () => setSpotlight(null),
    speak: speakViaBrowser,
  };

  const addBubble = (d: Extract<StatelessEvent, { type: 'agent_start' }>['data']) =>
    setBubbles((cur) => [
      ...cur,
      { id: d.messageId, name: d.agentName, color: d.agentColor, avatar: d.agentAvatar, text: '' },
    ]);
  const appendBubble = (id: string | undefined, delta: string) =>
    setBubbles((cur) => cur.map((b) => (b.id === id ? { ...b, text: b.text + delta } : b)));

  /** One director→agent request: read its SSE stream, play it, report what happened. */
  async function runOneRequest(
    directorState: DirectorState | undefined,
    signal: AbortSignal,
  ): Promise<{ nextState?: DirectorState; sawAgent: boolean; sawCueUser: boolean }> {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ topic, config: { agentIds: AGENT_IDS }, directorState }),
      signal,
    });
    if (!res.ok || !res.body) throw new Error(`请求失败: HTTP ${res.status}`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let nextState = directorState;
    let sawAgent = false;
    let sawCueUser = false;

    // Narration accumulates here and is spoken right before the next action /
    // at agent_end — mirrors how the offline path bakes consecutive text into a
    // single speech action.
    let narration = '';
    const flushSpeak = async () => {
      const t = narration.trim();
      narration = '';
      if (t) await speakViaBrowser(t);
    };

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });

      let sep: number;
      while ((sep = buf.indexOf('\n\n')) !== -1) {
        const frame = buf.slice(0, sep);
        buf = buf.slice(sep + 2);
        const dataLine = frame.split('\n').find((l) => l.startsWith('data:'));
        if (!dataLine) continue; // `:heartbeat` comment, etc.

        const event = JSON.parse(dataLine.slice(5).trim()) as StatelessEvent;
        switch (event.type) {
          case 'thinking':
            setStatus(event.data.stage === 'director' ? '🎬 导演思考下一个发言者…' : '⏳ 准备发言…');
            break;
          case 'agent_start':
            sawAgent = true;
            addBubble(event.data);
            setStatus(`💬 ${event.data.agentName} 发言中…`);
            break;
          case 'text_delta':
            appendBubble(event.data.messageId, event.data.content);
            narration += event.data.content;
            break;
          case 'action':
            await flushSpeak(); // finish speaking before doing the action
            await executeAction(
              {
                actionId: event.data.actionId,
                actionName: event.data.actionName,
                params: event.data.params,
              },
              handlers,
            );
            break;
          case 'agent_end':
            await flushSpeak();
            break;
          case 'cue_user':
            sawCueUser = true;
            break;
          case 'done':
            nextState = event.data.directorState;
            break;
          case 'error':
            setStatus('❌ ' + event.data.message);
            break;
        }
      }
    }
    return { nextState, sawAgent, sawCueUser };
  }

  async function start() {
    if (running) return;
    setBubbles([]);
    setWbTexts([]);
    setSpotlight(null);
    setRunning(true);

    const ac = new AbortController();
    abortRef.current = ac;
    try {
      let directorState: DirectorState | undefined;
      while (!ac.signal.aborted) {
        const { nextState, sawAgent, sawCueUser } = await runOneRequest(directorState, ac.signal);
        directorState = nextState;
        if (sawCueUser) {
          setStatus('🙋 轮到你了(本 demo 未接入用户输入,讨论在此暂停)。');
          break;
        }
        if (!sawAgent) {
          setStatus('✅ 这节讨论结束了。');
          break;
        }
        if ((directorState?.turnCount ?? 0) >= MAX_TURNS) {
          setStatus(`✅ 到达最大轮次 ${MAX_TURNS},结束。`);
          break;
        }
      }
    } catch (err) {
      if (!ac.signal.aborted) {
        setStatus('❌ ' + (err instanceof Error ? err.message : String(err)));
      } else {
        setStatus('⏹ 已停止。');
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  // Spotlight dims the slide and rings the focused element via a CSS variable.
  const slideStyle: CSSProperties = {};
  if (spotlight) (slideStyle as Record<string, string>)['--dim'] = String(spotlight.dim);
  const focused = (id: string) => (spotlight?.elementId === id ? 'slide-element focused' : 'slide-element');

  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: '24px 20px' }}>
      <h1 style={{ margin: '0 0 2px' }}>Mini-MAIC</h1>
      <p style={{ color: 'var(--muted)', marginTop: 0 }}>
        从零重写的 OpenMAIC 核心:多智能体编排 · 类型化 action · 流式播放。
      </p>

      <div style={{ display: 'flex', gap: 8, margin: '16px 0' }}>
        <input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="课堂主题,例如:勾股定理"
          disabled={running}
          style={{
            flex: 1,
            padding: '10px 12px',
            borderRadius: 10,
            border: '1px solid var(--border)',
            background: 'var(--panel-2)',
            color: 'var(--text)',
          }}
        />
        {running ? (
          <button onClick={stop} style={btn('#ef4444')}>
            停止
          </button>
        ) : (
          <button onClick={start} disabled={!topic.trim()} style={btn('var(--accent)')}>
            开始上课
          </button>
        )}
      </div>

      <div style={{ color: 'var(--muted)', fontSize: 13, minHeight: 20, marginBottom: 12 }}>
        {status}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 16 }}>
        {/* Stage: slide on top, whiteboard below */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className={spotlight ? 'slide spotlighting' : 'slide'} style={slideStyle}>
            <div
              className={focused('title')}
              style={{ left: '8%', top: '7%', width: '84%', height: '18%', background: '#1d4ed8', color: '#fff', fontWeight: 600 }}
            >
              {topic || '(主题)'}
            </div>
            <div
              id="img_1"
              className={focused('img_1')}
              style={{ left: '20%', top: '31%', width: '60%', height: '40%', background: '#334155', color: '#cbd5e1' }}
            >
              🖼 主图占位(img_1)
            </div>
            <div
              className={focused('point_1')}
              style={{ left: '14%', top: '76%', width: '72%', height: '16%', background: '#0f766e', color: '#ecfeff' }}
            >
              要点(point_1)
            </div>
          </div>

          <div className="whiteboard">
            {wbTexts.length === 0 && (
              <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#94a3b8' }}>
                白板(老师写字会出现在这里)
              </div>
            )}
            {wbTexts.map((t) => (
              <div
                key={t.id}
                className="wb-text"
                style={{ left: `${t.x}%`, top: `${t.y}%`, color: t.color, fontSize: t.fontSize, maxWidth: '80%' }}
              >
                {t.content}
              </div>
            ))}
          </div>
        </div>

        {/* Transcript */}
        <div style={{ background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 12, padding: '8px 12px', maxHeight: 560, overflowY: 'auto' }}>
          {bubbles.length === 0 && <div style={{ color: 'var(--muted)', padding: 8 }}>对话会出现在这里。</div>}
          {bubbles.map((b) => (
            <div key={b.id} className="bubble">
              <div className="who" style={{ color: b.color }}>
                {b.avatar} {b.name}
              </div>
              <div>{b.text || '…'}</div>
            </div>
          ))}
        </div>
      </div>
    </main>
  );
}

function btn(bg: string): CSSProperties {
  return {
    padding: '10px 16px',
    borderRadius: 10,
    border: 'none',
    background: bg,
    color: '#fff',
    fontWeight: 600,
  };
}
