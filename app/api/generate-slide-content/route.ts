/**
 * Mini-MAIC — 单页幻灯片内容生成接口（Stage 2）
 * ↔ OpenMAIC 课件生成流水线中的「大纲 → 单页元素 + 讲解脚本」阶段
 *
 * ## 端点
 *   POST /api/generate-slide-content
 *
 * ## 请求体
 *   | 字段                  | 类型           | 必填 | 说明                                      |
 *   |-----------------------|----------------|------|-------------------------------------------|
 *   | topic                 | string         | 是   | 授课主题（与 Stage 1 一致）               |
 *   | outline               | SceneOutline   | 是   | 当前页对应的知识点大纲                    |
 *   | slideIndex            | number?        | 否   | 当前页下标，默认 0                        |
 *   | totalSlides           | number?        | 否   | 总页数，默认 1                            |
 *   | languageDirective     | string?        | 否   | Stage 1 返回的授课语言指令                |
 *   | allTitles             | string[]?      | 否   | 全部页标题，供模型保持叙事连贯            |
 *   | previousSpeeches      | string[]?      | 否   | 前几页讲解词，避免重复开场                |
 *   | assignedImages        | string?        | 否   | 本页可用图片资源描述                      |
 *   | imageElementEnabled   | boolean?       | 否   | 是否允许插入图片元素                      |
 *   | generatedImageEnabled | boolean?       | 否   | 是否允许 AI 生成图片                      |
 *   | generatedVideoEnabled | boolean?       | 否   | 是否允许 AI 生成视频                      |
 *
 * ## 响应（200）
 *   { slide: CourseSlide }
 *   含 PPT 元素布局、讲解脚本 actions 等完整单页数据。
 *
 * ## 错误
 *   400 — 缺少 topic 或 outline.title
 *   500 — LLM 调用、结构校验或后处理失败
 *
 * ## 超时
 *   `maxDuration = 120` 秒；单页生成可能含多轮 LLM 与后处理，上限高于 Stage 1。
 */

import type { NextRequest } from 'next/server';
import { generateSlideContent } from '@/lib/ppt/generate-slide-content';
import type { SceneOutline } from '@/lib/ppt/types';

/** 服务端函数最长执行时间（秒）；单页内容生成耗时较长，设为 120。 */
export const maxDuration = 120;

/**
 * 根据单条知识点大纲生成一页完整幻灯片（元素 + 讲解脚本）。
 *
 * 流程：
 *   1. 解析 JSON body，校验 topic 与 outline.title
 *   2. 调用 `generateSlideContent()` 请求 LLM 并做结构规范化
 *   3. 返回 `{ slide }` 供客户端合并到课件列表
 *
 * 客户端通常按 slideIndex 顺序并发或串行调用本接口，逐页填充 slides[]。
 *
 * @param req - Next.js 请求对象
 * @returns JSON 响应；成功时含 slide，失败时含 `{ error: string }`
 */
export async function POST(req: NextRequest) {
  try {
    // ── 1. 解析请求体 ──
    const body = (await req.json()) as {
      outline?: SceneOutline;
      topic?: string;
      slideIndex?: number;
      totalSlides?: number;
      languageDirective?: string;
      allTitles?: string[];
      previousSpeeches?: string[];
      assignedImages?: string;
      imageElementEnabled?: boolean;
      generatedImageEnabled?: boolean;
      generatedVideoEnabled?: boolean;
    };
    const topic = body.topic?.trim() ?? '';
    const outline = body.outline;
    const slideIndex = body.slideIndex ?? 0;
    const totalSlides = body.totalSlides ?? 1;

    if (!topic || !outline?.title) {
      return Response.json({ error: 'Missing topic or outline' }, { status: 400 });
    }

    // ── 2. 生成单页幻灯片（含元素布局与讲解 actions）──
    const slide = await generateSlideContent(outline, topic, slideIndex, totalSlides, {
      languageDirective: body.languageDirective,
      allTitles: body.allTitles,
      previousSpeeches: body.previousSpeeches,
      assignedImages: body.assignedImages,
      imageElementEnabled: body.imageElementEnabled,
      generatedImageEnabled: body.generatedImageEnabled,
      generatedVideoEnabled: body.generatedVideoEnabled,
    });
    // ── 3. 返回完整单页数据 ──
    return Response.json({ slide });
  } catch (err) {
    // 结构校验失败、LLM 异常等统一映射为 500
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message }, { status: 500 });
  }
}
