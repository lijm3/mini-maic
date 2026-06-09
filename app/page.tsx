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

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { DirectorState, StatelessEvent } from '@/lib/types';
import { useMediaQuery } from '@/lib/use-media-query';
import { executeAction, speakViaBrowser, type ActionHandlers } from '@/lib/action-engine';
import {
  resolveSpotlightElementId,
} from '@/lib/teaching-pointer';
import {
  wbSizeToPercent,
  wbToPercent,
} from '@/lib/whiteboard';
import { resolveWbPlacement, type WbRect } from '@/lib/whiteboard-layout';
import type { CourseSlide, SceneOutline } from '@/lib/ppt/types';
import { nextSlideIndex } from '@/lib/ppt/format-outline';
import { playSlideScript } from '@/lib/ppt/play-slide-script';
import { PptScreenCanvas } from '@/components/ppt/PptScreenCanvas';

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
  width: number;
  height: number;
  color?: string;
  fontSize?: number;
}

const AGENT_IDS = ['teacher', 'student'];
const MAX_TURNS = 8; // safety bound (the director usually ends earlier)

interface ProviderSummary {
  inferenceConcurrency: number;
  inference: { id: string; name: string; model: string }[];
}

const IDLE_STATUS = '输入主题，点击「开始上课」。';

async function fetchProviderSummary(): Promise<ProviderSummary | null> {
  try {
    const res = await fetch('/api/model-providers');
    if (!res.ok) return null;
    return (await res.json()) as ProviderSummary;
  } catch {
    return null;
  }
}

function formatInferenceConcurrency(concurrency?: number): string {
  if (concurrency != null && concurrency > 0) {
    return `推理并发 ×${concurrency}`;
  }
  return '推理并发（读取配置中…）';
}

function idleStatusWithProviders(summary: ProviderSummary | null): string {
  if (!summary?.inferenceConcurrency) return IDLE_STATUS;
  return `${IDLE_STATUS} Stage2 ${formatInferenceConcurrency(summary.inferenceConcurrency)}。`;
}

export default function Home() {
  const [topic, setTopic] = useState('勾股定理');
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState(IDLE_STATUS);
  const [providerSummary, setProviderSummary] = useState<ProviderSummary | null>(null);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [slides, setSlides] = useState<CourseSlide[]>([]);
  const [slideIndex, setSlideIndex] = useState(0);
  const [wbTexts, setWbTexts] = useState<WbText[]>([]);
  const [spotlight, setSpotlight] = useState<{ elementId: string; dim: number } | null>(null);
  const [laser, setLaser] = useState<{ elementId: string; color?: string } | null>(null);
  const languageDirectiveRef = useRef('');
  const abortRef = useRef<AbortController | null>(null);
  const slideIndexRef = useRef(0);
  const slidesRef = useRef<CourseSlide[]>([]);
  const wbTextsRef = useRef<WbText[]>([]);
  const spotlightRef = useRef<{ elementId: string; dim: number } | null>(null);
  const stageViewportRef = useRef<HTMLDivElement>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const isMobile = useMediaQuery('(max-width: 640px)');
  const [mobilePanel, setMobilePanel] = useState<'stage' | 'chat'>('stage');

  slidesRef.current = slides;
  wbTextsRef.current = wbTexts;
  spotlightRef.current = spotlight;

  useEffect(() => {
    void fetchProviderSummary().then((summary) => {
      if (!summary) return;
      setProviderSummary(summary);
      setStatus((prev) => (prev === IDLE_STATUS ? idleStatusWithProviders(summary) : prev));
    });
  }, []);

  function applySpotlight(rawId: string, dim = 0.62) {
    const slide = slidesRef.current[slideIndexRef.current];
    if (!slide) return;
    const resolved = resolveSpotlightElementId(rawId, slide.canvas.elements);
    if (!resolved) return;
    setLaser(null);
    setSpotlight({ elementId: resolved, dim });
  }

  function applyLaser(rawId: string, color?: string) {
    const slide = slidesRef.current[slideIndexRef.current];
    if (!slide) return;
    const resolved = resolveSpotlightElementId(rawId, slide.canvas.elements);
    if (!resolved) return;
    setSpotlight(null);
    setLaser({ elementId: resolved, color });
  }

  async function playSlideVideo(rawId: string): Promise<void> {
    const slide = slidesRef.current[slideIndexRef.current];
    if (!slide) return;
    const resolved = resolveSpotlightElementId(rawId, slide.canvas.elements) ?? rawId;
    const host = document.getElementById(resolved);
    const video = host?.querySelector('video');
    if (!video) return;
    try {
      await video.play();
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        video.addEventListener('ended', done, { once: true });
        video.addEventListener('error', done, { once: true });
      });
    } catch {
      /* autoplay blocked */
    }
  }

  /** 口播（讨论阶段）；幻灯片讲解用预生成 script */
  async function speakNarration(text: string) {
    const clean = text.trim();
    if (clean) await speakViaBrowser(clean);
  }

  /** OpenMAIC Stage2b：按预生成脚本逐页 spotlight → 口播 */
  async function teachSlideWithScript(slide: CourseSlide, pageNum: number, signal: AbortSignal) {
    if (!slide.script?.length) return;

    const messageId = `script-${slide.id}-${Date.now()}`;
    addBubble({
      messageId,
      agentId: 'teacher',
      agentName: '老师',
      agentColor: '#7c3aed',
      agentAvatar: '👨‍🏫',
    });
    setStatus(`📖 正在讲解第 ${pageNum} 页：${slide.title}…`);

    await playSlideScript({
      script: slide.script,
      handlers: {
        ...handlers,
        speak: async (text) => {
          appendBubble(messageId, text);
          await speakViaBrowser(text);
        },
      },
      onDiscussion: async (params) => {
        if (!params.topic) return;
        setStatus(`💬 课堂讨论：${params.topic}`);
        let directorState: DirectorState | undefined;
        for (let t = 0; t < 3; t++) {
          const { nextState, sawCueUser, sawAgent } = await runOneRequest(
            directorState,
            signal,
            slidesRef.current,
            slideIndexRef.current,
            {
              discussionContext: {
                topic: params.topic,
                prompt: params.prompt,
                triggerAgentId: params.agentId,
              },
            },
          );
          directorState = nextState;
          if (sawCueUser || !sawAgent) break;
        }
      },
      signal,
    });
  }

  // ── Action-engine handlers, wired to React state (functional updates → no stale closures) ──
  const handlers: ActionHandlers = {
    drawText: (p) => {
      setSpotlight(null);
      setWbTexts((cur) => {
        const existing: WbRect[] = cur.map((t) => ({
          x: t.x,
          y: t.y,
          width: t.width,
          height: t.height,
        }));
        const placed = resolveWbPlacement(existing, p);
        return [
          ...cur,
          {
            id: `wb-${cur.length}-${placed.x}-${placed.y}`,
            content: p.content,
            x: placed.x,
            y: placed.y,
            width: placed.width,
            height: placed.height,
            color: p.color,
            fontSize: p.fontSize,
          },
        ];
      });
    },
    goSlide: (index) => goToSlide(index),
    clearWhiteboard: () => setWbTexts([]),
    spotlight: (elementId, dim) => applySpotlight(elementId, dim),
    laser: (elementId, color) => applyLaser(elementId, color),
    clearSpotlight: () => setSpotlight(null),
    clearLaser: () => setLaser(null),
    playVideo: playSlideVideo,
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
    slidesPayload: CourseSlide[],
    currentSlideIndex: number,
    extra?: {
      discussionContext?: { topic: string; prompt?: string; triggerAgentId?: string };
    },
  ): Promise<{
    nextState?: DirectorState;
    sawAgent: boolean;
    sawCueUser: boolean;
    lastAgentId?: string;
  }> {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        topic,
        config: { agentIds: AGENT_IDS },
        directorState,
        slides: slidesPayload,
        currentSlideIndex,
        languageDirective: languageDirectiveRef.current,
        wbElementCount: wbTextsRef.current.length,
        discussionContext: extra?.discussionContext,
      }),
      signal,
    });
    if (!res.ok || !res.body) throw new Error(`请求失败: HTTP ${res.status}`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let nextState = directorState;
    let sawAgent = false;
    let sawCueUser = false;
    let lastAgentId: string | undefined;
    let speakingAgentId: string | undefined;

    // Narration accumulates here and is spoken right before the next action /
    // at agent_end — mirrors how the offline path bakes consecutive text into a
    // single speech action.
    let narration = '';
    const flushSpeak = async () => {
      const t = narration.trim();
      narration = '';
      if (t) await speakNarration(t);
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
            lastAgentId = event.data.agentId;
            speakingAgentId = event.data.agentId;
            if (event.data.agentId === 'teacher') setSpotlight(null);
            addBubble(event.data);
            setStatus(`💬 ${event.data.agentName} 发言中…`);
            break;
          case 'text_delta':
            appendBubble(event.data.messageId, event.data.content);
            narration += event.data.content;
            break;
          case 'action':
            if (event.data.actionName === 'spotlight' || event.data.actionName === 'laser') {
              if (narration.trim()) await flushSpeak();
              await executeAction(
                {
                  actionId: event.data.actionId,
                  actionName: event.data.actionName,
                  params: event.data.params,
                },
                handlers,
              );
            } else {
              await flushSpeak();
              await executeAction(
                {
                  actionId: event.data.actionId,
                  actionName: event.data.actionName,
                  params: event.data.params,
                },
                handlers,
              );
            }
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
            throw new Error(event.data.message);
        }
      }
    }
    return { nextState, sawAgent, sawCueUser, lastAgentId };
  }

  /** 切换到指定页（手动 / show_slide / 自动翻页共用） */
  function goToSlide(index: number) {
    const max = Math.max(0, slidesRef.current.length - 1);
    const next = Math.min(Math.max(0, index), max);
    if (next === slideIndexRef.current) {
      if (wbTextsRef.current.length > 0) {
        setWbTexts([]);
        setSpotlight(null);
      }
      return;
    }
    slideIndexRef.current = next;
    setSlideIndex(next);
    setWbTexts([]);
    setSpotlight(null);
    const title = slidesRef.current[next]?.title;
    if (title) setStatus(`📄 第 ${next + 1} 页：${title}`);
  }

  function onStageTouchStart(e: React.TouchEvent) {
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  }

  function onStageTouchEnd(e: React.TouchEvent) {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || slides.length === 0) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    goToSlide(slideIndexRef.current + (dx < 0 ? 1 : -1));
  }

  async function toggleStageFullscreen() {
    const el = stageViewportRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      /* 部分浏览器需用户手势或不支持 */
    }
  }

  /** 老师讲完一页后自动切到下一页（模型常忘记 show_slide）。 */
  function advanceSlideIfNeeded(slidesPayload: CourseSlide[], teacherSpoke: boolean) {
    if (!teacherSpoke) return;
    const cur = slideIndexRef.current;
    const next = nextSlideIndex(slidesPayload, cur);
    if (next === cur) return;
    goToSlide(next);
  }

  async function start() {
    if (running) return;
    setBubbles([]);
    setSlides([]);
    setSlideIndex(0);
    setWbTexts([]);
    setSpotlight(null);
    setRunning(true);

    const ac = new AbortController();
    abortRef.current = ac;
    try {
      setStatus('📋 Stage1：正在拆分知识点大纲…');
      const outlineRes = await fetch('/api/plan-outlines', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ topic }),
        signal: ac.signal,
      });
      if (!outlineRes.ok) throw new Error(`规划大纲失败: HTTP ${outlineRes.status}`);
      const outlineBody = (await outlineRes.json()) as {
        outlines?: SceneOutline[];
        languageDirective?: string;
        error?: string;
      };
      if (!outlineBody.outlines?.length) {
        throw new Error(outlineBody.error || '未能生成知识点大纲');
      }

      const languageDirective = outlineBody.languageDirective ?? '';
      languageDirectiveRef.current = languageDirective;
      const allTitles = outlineBody.outlines.map((o) => o.title);

      const providers =
        (await fetchProviderSummary()) ?? providerSummary ?? undefined;
      if (providers) setProviderSummary(providers);
      const inferenceConcurrency = providers?.inferenceConcurrency;

      setStatus(
        `🎨 Stage2：${formatInferenceConcurrency(inferenceConcurrency)}，并行生成 ${outlineBody.outlines.length} 页（2a + 2b 脚本）…`,
      );
      const genRes = await fetch('/api/generate-all-slides', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          topic,
          outlines: outlineBody.outlines,
          languageDirective,
          allTitles,
        }),
        signal: ac.signal,
      });
      if (!genRes.ok) throw new Error(`批量生成幻灯片失败: HTTP ${genRes.status}`);
      const genBody = (await genRes.json()) as {
        slides?: CourseSlide[];
        meta?: { inferenceConcurrency?: number };
        error?: string;
      };
      if (!genBody.slides?.length) {
        throw new Error(genBody.error || '未能生成幻灯片');
      }

      const generated = genBody.slides;
      const concurrency =
        genBody.meta?.inferenceConcurrency ?? providers?.inferenceConcurrency;
      if (concurrency != null) {
        setProviderSummary((prev) =>
          prev ? { ...prev, inferenceConcurrency: concurrency } : prev,
        );
      }
      setSlides([...generated]);

      const planBody = { slides: generated };
      setSlideIndex(0);
      slideIndexRef.current = 0;
      setStatus(
        `📑 已生成 ${generated.length} 页（${formatInferenceConcurrency(concurrency)}），开始按脚本讲解…`,
      );

      for (let i = 0; i < generated.length; i++) {
        if (ac.signal.aborted) break;
        goToSlide(i);
        await teachSlideWithScript(generated[i], i + 1, ac.signal);
      }

      if (ac.signal.aborted) return;
      setSpotlight(null);
      setStatus('💬 幻灯片讲解完成，进入师生讨论…');

      let directorState: DirectorState | undefined;
      while (!ac.signal.aborted) {
        const slideAtStart = slideIndexRef.current;
        const { nextState, sawAgent, sawCueUser, lastAgentId } = await runOneRequest(
          directorState,
          ac.signal,
          planBody.slides,
          slideAtStart,
        );
        directorState = nextState;
        // 模型未 show_slide 时，老师讲完自动翻页
        if (lastAgentId === 'teacher' && slideIndexRef.current === slideAtStart) {
          advanceSlideIfNeeded(planBody.slides, true);
        }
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
  const currentSlide = slides[slideIndex];

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <h1>Mini-MAIC</h1>
          <p>多智能体编排 · 类型化 action · 流式播放</p>
        </div>
      </header>

      <div className="control-row">
        <input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="课堂主题,例如:勾股定理"
          disabled={running}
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

      <div className="status-line">{status}</div>

      {isMobile && (
        <div className="mobile-tabs" role="tablist" aria-label="课堂视图">
          <button
            type="button"
            role="tab"
            aria-selected={mobilePanel === 'stage'}
            className={mobilePanel === 'stage' ? 'mobile-tab active' : 'mobile-tab'}
            onClick={() => setMobilePanel('stage')}
          >
            课堂
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePanel === 'chat'}
            className={mobilePanel === 'chat' ? 'mobile-tab active' : 'mobile-tab'}
            onClick={() => setMobilePanel('chat')}
          >
            对话{bubbles.length > 0 ? ` (${bubbles.length})` : ''}
          </button>
        </div>
      )}

      <div
        className={`classroom-grid${isMobile ? ` mobile-panel-${mobilePanel}` : ''}`}
      >
        <section className="stage-shell">
          {/* 单一 16:9 舞台：幻灯片与白板互斥，↔ OpenMAIC canvas-area */}
          <div
            ref={stageViewportRef}
            className="stage-viewport"
            onTouchStart={isMobile ? onStageTouchStart : undefined}
            onTouchEnd={isMobile ? onStageTouchEnd : undefined}
          >
            {wbTexts.length === 0 ? (
              <>
                {currentSlide ? (
                  <PptScreenCanvas
                    slide={currentSlide}
                    spotlightElementId={spotlight?.elementId}
                    laserElementId={laser?.elementId}
                    laserColor={laser?.color}
                    dimOpacity={spotlight?.dim}
                  />
                ) : (
                  <div className="slide ppt-slide">
                    <div className="ppt-placeholder">
                      <h2>{topic || '课堂主题'}</h2>
                      <p>点击「开始上课」将自动规划大纲并生成 OpenMAIC 风格 PPT</p>
                    </div>
                  </div>
                )}
                {slides.length > 0 && (
                  <div className="slide-pagination">
                    第 {slideIndex + 1} / {slides.length} 页 · {currentSlide?.title}
                  </div>
                )}
              </>
            ) : (
              <div className="whiteboard whiteboard-open">
                <div className="whiteboard-toolbar">
                  <span className="whiteboard-toolbar-icon">✏️</span>
                  <span className="whiteboard-toolbar-title">老师白板</span>
                  {slides.length > 0 && (
                    <span className="whiteboard-toolbar-slide">
                      第 {slideIndex + 1} 页 · {currentSlide?.title}
                    </span>
                  )}
                  <span className="whiteboard-toolbar-count">{wbTexts.length} 处板书</span>
                </div>
                <div className="whiteboard-canvas">
                  {wbTexts.map((t) => {
                    const pos = wbToPercent(t.x, t.y);
                    const size = wbSizeToPercent(t.width, t.height);
                    return (
                      <div
                        key={t.id}
                        className="wb-text"
                        style={{
                          left: pos.left,
                          top: pos.top,
                          width: size.width,
                          height: size.height,
                          color: t.color,
                          fontSize: t.fontSize,
                        }}
                      >
                        {t.content}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {slides.length > 0 && (
            <div className="slide-nav">
              <button
                type="button"
                className="slide-nav-btn"
                disabled={slideIndex <= 0}
                onClick={() => goToSlide(slideIndex - 1)}
                title="上一页"
              >
                ‹ 上一页
              </button>
              <div className="slide-dots">
                {slides.map((s, i) => (
                  <button
                    key={s.id}
                    type="button"
                    className={i === slideIndex ? 'slide-dot active' : 'slide-dot'}
                    onClick={() => goToSlide(i)}
                    title={s.title}
                    aria-label={`第 ${i + 1} 页：${s.title}`}
                    aria-current={i === slideIndex ? 'true' : undefined}
                  />
                ))}
              </div>
              <button
                type="button"
                className="slide-nav-btn"
                disabled={slideIndex >= slides.length - 1}
                onClick={() => goToSlide(slideIndex + 1)}
                title="下一页"
              >
                下一页 ›
              </button>
              {isMobile && currentSlide && (
                <button
                  type="button"
                  className="slide-nav-btn slide-fullscreen-btn"
                  onClick={toggleStageFullscreen}
                  title="全屏查看幻灯片"
                >
                  全屏
                </button>
              )}
            </div>
          )}
          {isMobile && slides.length > 0 && (
            <p className="mobile-swipe-hint">左右滑动可翻页 · 横屏查看更清晰</p>
          )}
        </section>

        <aside className="transcript">
          {bubbles.length === 0 && <div className="empty-transcript">对话会出现在这里。</div>}
          {bubbles.map((b) => (
            <div key={b.id} className="bubble">
              <div className="who" style={{ color: b.color }}>
                {b.avatar} {b.name}
              </div>
              <div>{b.text || '…'}</div>
            </div>
          ))}
        </aside>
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
