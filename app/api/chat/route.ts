/**
 * Mini-MAIC — Chat SSE 接口
 * ↔ OpenMAIC app/api/chat/route.ts
 *
 * ## 端点
 *   POST /api/chat
 *
 * ## 请求体 (ChatRequest)
 *   { topic, config: { agentIds }, directorState? }
 *
 * ## 响应
 *   Server-Sent Events 流，每帧格式：
 *     data: {"type":"text_delta","data":{...}}\n\n
 *   心跳（防代理超时）：
 *     :heartbeat\n\n
 *
 * ## 无状态契约
 *   每次请求只跑一轮「导演 → 智能体」；客户端用返回的 `directorState`
 *   再次 POST 以推进多轮讨论（见 app/page.tsx 循环）。
 *
 * ## 超时
 *   `maxDuration = 60` 秒（Vercel/Next 服务端函数上限）。
 */

import type { NextRequest } from 'next/server';
import { orchestrate } from '@/lib/orchestrator';
import type { ChatRequest, StatelessEvent } from '@/lib/types';

/** 服务端函数最长执行时间（秒）。 */
export const maxDuration = 60;

/**
 * 处理一次课堂请求，立即返回 SSE 可读流；事件在后台异步泵送。
 *
 * 流程：
 *   1. 校验 JSON body（topic + agentIds 必填）
 *   2. 创建 TransformStream，writer 在后台 IIFE 中写入
 *   3. 启动 15s 心跳，防止中间层断开空闲连接
 *   4. for-await orchestrate() 产出的事件 → SSE data 帧
 *   5. 异常时发送 error 事件；客户端 abort 时静默结束
 *
 * @param req - Next.js 请求对象；`req.signal` 用于感知客户端断开
 * @returns SSE 流（text/event-stream）或 400 JSON 错误
 */
export async function POST(req: NextRequest) {
  const encoder = new TextEncoder();

  // ── 1. 解析并校验请求体 ──
  let body: ChatRequest;
  try {
    body = (await req.json()) as ChatRequest;
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), { status: 400 });
  }
  if (!body?.topic || !body.config?.agentIds?.length) {
    return new Response(JSON.stringify({ error: 'Missing topic or config.agentIds' }), {
      status: 400,
    });
  }

  const signal = req.signal;
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();

  // ── 2. 后台泵送事件（不阻塞 Response 返回）──
  const HEARTBEAT_MS = 15_000;
  (async () => {
    // 定时发送 SSE 注释行，保持连接活跃
    let hb: ReturnType<typeof setInterval> | null = setInterval(() => {
      writer.write(encoder.encode(`:heartbeat\n\n`)).catch(() => {});
    }, HEARTBEAT_MS);
    const stopHb = () => {
      if (hb) {
        clearInterval(hb);
        hb = null;
      }
    };

    /**
     * 将 StatelessEvent 序列化为 SSE data 帧。
     * 格式：`data: {"type":"...","data":{...}}\n\n`
     */
    const send = (e: StatelessEvent) =>
      writer.write(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));

    try {
      for await (const event of orchestrate(body, signal)) {
        if (signal.aborted) break;
        await send(event);
      }
    } catch (err) {
      // 用户主动取消时不发 error；其他异常通知客户端
      if (!signal.aborted) {
        await send({
          type: 'error',
          data: { message: err instanceof Error ? err.message : String(err) },
        }).catch(() => {});
      }
    } finally {
      stopHb();
      await writer.close().catch(() => {});
    }
  })();

  // ── 3. 立即把 readable 端交给客户端 ──
  return new Response(readable, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
}
