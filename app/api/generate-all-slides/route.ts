/**
 * Mini-MAIC — 批量幻灯片生成接口（Stage 2 并发）
 *
 * POST /api/generate-all-slides
 *
 * Stage1 完成后调用：2a 按 INFERENCE_* 槽位并行，2b 串行生成脚本。
 */

import type { NextRequest } from 'next/server';
import { generateAllSlidesFromOutlines } from '@/lib/ppt/generate-slide-content';
import { getInferenceConcurrency, summarizeProvidersPublic } from '@/lib/model-providers';
import type { SceneOutline } from '@/lib/ppt/types';

export const maxDuration = 300;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      topic?: string;
      outlines?: SceneOutline[];
      languageDirective?: string;
      allTitles?: string[];
      assignedImages?: string;
      imageElementEnabled?: boolean;
      generatedImageEnabled?: boolean;
      generatedVideoEnabled?: boolean;
    };

    const topic = body.topic?.trim() ?? '';
    const outlines = body.outlines ?? [];
    if (!topic || outlines.length === 0) {
      return Response.json({ error: 'Missing topic or outlines' }, { status: 400 });
    }

    const slides = await generateAllSlidesFromOutlines(
      topic,
      outlines,
      body.languageDirective ?? '',
      {
        allTitles: body.allTitles,
        assignedImages: body.assignedImages,
        imageElementEnabled: body.imageElementEnabled,
        generatedImageEnabled: body.generatedImageEnabled,
        generatedVideoEnabled: body.generatedVideoEnabled,
      },
    );

    return Response.json({
      slides,
      meta: {
        inferenceConcurrency: getInferenceConcurrency(),
        providers: summarizeProvidersPublic(),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message }, { status: 500 });
  }
}
