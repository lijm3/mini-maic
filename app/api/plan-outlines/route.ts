/**
 * Mini-MAIC — PPT 大纲规划接口（Stage 1）
 * ↔ OpenMAIC 课件生成流水线中的「需求 → 大纲」阶段
 *
 * ## 端点
 *   POST /api/plan-outlines
 *
 * ## 请求体
 *   | 字段              | 类型      | 必填 | 说明                                   |
 *   |-------------------|-----------|------|----------------------------------------|
 *   | topic             | string    | 是   | 授课主题                               |
 *   | pdfContent        | string?   | 否   | 上传 PDF 提取的文本，供模型参考        |
 *   | availableImages   | string?   | 否   | 可用图片资源描述                       |
 *   | userProfile       | string?   | 否   | 学员画像，影响讲解深度与举例风格       |
 *   | researchContext   | string?   | 否   | 额外检索/背景材料                      |
 *   | imageEnabled      | boolean?  | 否   | 是否允许在后续幻灯片中插入图片元素     |
 *   | videoEnabled      | boolean?  | 否   | 是否允许在后续幻灯片中插入视频元素     |
 *
 * ## 响应（200）
 *   { languageDirective: string, outlines: SceneOutline[] }
 *   - languageDirective：推断的授课语言指令，供 Stage 2 沿用
 *   - outlines：按知识点拆分的场景大纲列表
 *
 * ## 错误
 *   400 — 缺少 topic
 *   500 — LLM 调用或解析失败
 *
 * ## 超时
 *   `maxDuration = 60` 秒（Vercel/Next 服务端函数上限）。
 */

import type { NextRequest } from 'next/server';
import { planOutlines } from '@/lib/ppt/plan-outlines';

/** 服务端函数最长执行时间（秒）；大纲规划通常一次 LLM 调用即可完成。 */
export const maxDuration = 60;

/**
 * 将授课主题拆分为知识点大纲列表。
 *
 * 流程：
 *   1. 解析 JSON body，校验 topic 非空
 *   2. 调用 `planOutlines()` 组装 prompt 并请求 LLM
 *   3. 返回 languageDirective + outlines 供客户端进入 Stage 2
 *
 * @param req - Next.js 请求对象
 * @returns JSON 响应；成功时含大纲数组，失败时含 `{ error: string }`
 */
export async function POST(req: NextRequest) {
  try {
    // ── 1. 解析请求体 ──
    const body = (await req.json()) as {
      topic?: string;
      pdfContent?: string;
      availableImages?: string;
      userProfile?: string;
      researchContext?: string;
      imageEnabled?: boolean;
      videoEnabled?: boolean;
    };
    const topic = body.topic?.trim() ?? '';
    if (!topic) {
      return Response.json({ error: 'Missing topic' }, { status: 400 });
    }

    // ── 2. 调用大纲规划核心逻辑 ──
    const result = await planOutlines({
      topic,
      pdfContent: body.pdfContent,
      availableImages: body.availableImages,
      userProfile: body.userProfile,
      researchContext: body.researchContext,
      imageEnabled: body.imageEnabled,
      videoEnabled: body.videoEnabled,
    });
    // ── 3. 返回结构化大纲 ──
    return Response.json(result);
  } catch (err) {
    // LLM 超时、JSON 解析失败等统一映射为 500
    const message = err instanceof Error ? err.message : String(err);
    return Response.json({ error: message }, { status: 500 });
  }
}
