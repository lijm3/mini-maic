/**
 * Mini-MAIC — Chat SSE Endpoint
 * ↔ OpenMAIC app/api/chat/route.ts
 *
 * POST /api/chat → a Server-Sent Events stream of StatelessEvent.
 * Stateless: one director→agent cycle per request (see lib/orchestrator.ts). The
 * client re-POSTs with the returned `directorState` to advance the discussion.
 *
 * SSE wire format is identical to the real project: each event is a line
 * `data: <json>\n\n`; periodic `:heartbeat\n\n` comments keep the connection warm.
 */

import type { NextRequest } from 'next/server';
import { orchestrate } from '@/lib/orchestrator';
import type { ChatRequest, StatelessEvent } from '@/lib/types';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const encoder = new TextEncoder();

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

  // Pump events in the background. ↔ the real route's background async IIFE.
  const HEARTBEAT_MS = 15_000;
  (async () => {
    let hb: ReturnType<typeof setInterval> | null = setInterval(() => {
      writer.write(encoder.encode(`:heartbeat\n\n`)).catch(() => {});
    }, HEARTBEAT_MS);
    const stopHb = () => {
      if (hb) {
        clearInterval(hb);
        hb = null;
      }
    };

    const send = (e: StatelessEvent) =>
      writer.write(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));

    try {
      for await (const event of orchestrate(body, signal)) {
        if (signal.aborted) break;
        await send(event);
      }
    } catch (err) {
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

  return new Response(readable, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
}
