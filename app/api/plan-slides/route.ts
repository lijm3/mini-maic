/**
 * Mini-MAIC — 知识点幻灯片规划接口（轻量版）
 * ↔ OpenMAIC 课件生成中的「主题 → 知识点分页」步骤
 *
 * ## 端点
 *   POST /api/plan-slides
 *
 * ## 与 /api/plan-outlines 的区别
 *   - plan-outlines（Stage 1）：输出详细 SceneOutline，供后续逐页生成元素
 *   - plan-slides（本接口）：一步产出 KnowledgeSlide[]，结构更轻，适合快速预览
 *
 * ## 请求体
 *   { topic: string }  — topic 必填，授课主题
 *
 * ## 响应（200）
 *   { slides: KnowledgeSlide[] }
 *   每个元素对应一个知识点页的基本元数据（标题、要点等）。
 *
 * ## 错误
 *   400 — JSON 非法或缺少 topic
 *   500 — LLM 调用失败
 *
 * ## 超时
 *   `maxDuration = 30` 秒；仅做知识点拆分，不涉及单页元素生成。
 */

import type { NextRequest } from 'next/server';
import { planKnowledgeSlides } from '@/lib/slides';

/** 服务端函数最长执行时间（秒）；知识点拆分通常较快。 */
export const maxDuration = 30;

/**
 * 将授课主题拆分为多个知识点幻灯片元数据。
 *
 * 流程：
 *   1. 解析并校验 JSON body（topic 非空）
 *   2. 调用 `planKnowledgeSlides()` 请求 LLM 拆分知识点
 *   3. 返回 slides 数组供客户端渲染或进入后续生成流程
 *
 * 支持 `req.signal` 传递，客户端 abort 时可取消进行中的 LLM 请求。
 *
 * @param req - Next.js 请求对象
 * @returns JSON 响应；成功时含 slides，失败时含 `{ error: string }`
 */
export async function POST(req: NextRequest) {
  // ── 1. 解析并校验请求体 ──
  let topic: string;
  try {
    const body = (await req.json()) as { topic?: string };
    topic = body.topic?.trim() ?? '';
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (!topic) {
    return Response.json({ error: 'Missing topic' }, { status: 400 });
  }

  // ── 2. 调用知识点拆分逻辑 ──
  try {
    const slides = await planKnowledgeSlides(topic, req.signal);
    // ── 3. 返回幻灯片元数据列表 ──
    return Response.json({ slides });
  } catch (err) {
    // LLM 异常或客户端取消后的错误统一映射为 500
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message }, { status: 500 });
  }
}
