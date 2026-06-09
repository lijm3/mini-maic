/**
 * Mini-MAIC — Stage1 课程大纲规划
 * ↔ OpenMAIC outline-generator.ts + requirements-to-outlines/*
 *
 * ## 职责
 *   根据用户主题（及可选 PDF/图片/调研上下文）调用 LLM 生成
 *   SceneOutline[] 与 languageDirective；失败时返回三页 fallback 大纲。
 *
 * ## 在流水线中的位置
 *   幻灯片流水线入口：generateAllSlides → planOutlines → generateSlideContent（逐页）。
 *   API 路由 /api/plan-outlines 亦直接暴露本函数。
 */

import { callLLM } from '@/lib/llm';
import { buildPrompt, PROMPT_IDS } from '@/lib/prompts';
import { AGENTS } from '@/lib/agents';
import { formatTeacherPersonaForPrompt } from './prompt-formatters';
import { parseJsonResponse } from './parse-json';
import type { SceneOutline } from './types';

/** LLM 未返回 languageDirective 时的默认教学语言说明。 */
export const DEFAULT_LANGUAGE_DIRECTIVE =
  'Teach in the language that matches the user requirement.';

/** LLM 原始大纲项，字段可能缺失。 */
interface RawSceneOutline {
  id?: string;
  type?: string;
  title?: string;
  description?: string;
  keyPoints?: string[];
  order?: number;
}

/** planOutlines 返回值：语言指令 + 排序后的大纲列表。 */
export interface PlanOutlinesResult {
  languageDirective: string;
  outlines: SceneOutline[];
}

/** planOutlines 入参，支持字符串简写或完整选项对象。 */
export interface PlanOutlinesOptions {
  topic: string;
  pdfContent?: string;
  availableImages?: string;
  userProfile?: string;
  researchContext?: string;
  imageEnabled?: boolean;
  videoEnabled?: boolean;
}

/**
 * Stage1：将用户需求转为有序 SceneOutline 列表。
 *
 * @param topicOrOptions - 主题字符串或完整 PlanOutlinesOptions
 */
export async function planOutlines(
  topicOrOptions: string | PlanOutlinesOptions,
): Promise<PlanOutlinesResult> {
  const opts: PlanOutlinesOptions =
    typeof topicOrOptions === 'string' ? { topic: topicOrOptions } : topicOrOptions;

  const teacherContext = formatTeacherPersonaForPrompt(Object.values(AGENTS));
  const availableImages = opts.availableImages ?? 'No images available';
  const hasSourceImages =
    availableImages !== 'No images available' && !availableImages.includes('No images');
  const imageEnabled = opts.imageEnabled ?? false;
  const videoEnabled = opts.videoEnabled ?? false;

  const prompts = buildPrompt(PROMPT_IDS.REQUIREMENTS_TO_OUTLINES, {
    requirement: opts.topic,
    pdfContent: opts.pdfContent ?? 'None',
    availableImages,
    userProfile: opts.userProfile ?? '',
    hasSourceImages,
    imageEnabled,
    videoEnabled,
    mediaEnabled: imageEnabled || videoEnabled,
    researchContext: opts.researchContext ?? 'None',
    teacherContext,
  });

  if (!prompts) {
    return {
      languageDirective: DEFAULT_LANGUAGE_DIRECTIVE,
      outlines: fallbackOutlines(opts.topic),
    };
  }

  try {
    const raw = await callLLM({ system: prompts.system, prompt: prompts.user });
    const parsed = parseJsonResponse<
      { languageDirective?: string; outlines?: RawSceneOutline[] } | RawSceneOutline[]
    >(raw);

    let languageDirective = DEFAULT_LANGUAGE_DIRECTIVE;
    let rawOutlines: RawSceneOutline[];

    if (Array.isArray(parsed)) {
      rawOutlines = parsed;
    } else if (parsed?.outlines) {
      languageDirective = parsed.languageDirective?.trim() || DEFAULT_LANGUAGE_DIRECTIVE;
      rawOutlines = parsed.outlines;
    } else {
      return {
        languageDirective: DEFAULT_LANGUAGE_DIRECTIVE,
        outlines: fallbackOutlines(opts.topic),
      };
    }

    const slides = rawOutlines
      .filter((o) => !o.type || o.type === 'slide')
      .map((o, i) => ({
        title: o.title || `知识点 ${i + 1}`,
        description: o.description || '',
        keyPoints: Array.isArray(o.keyPoints) ? o.keyPoints : [],
        order: typeof o.order === 'number' ? o.order : i,
      }))
      .sort((a, b) => a.order - b.order);

    if (slides.length > 0) {
      return { languageDirective, outlines: slides };
    }
  } catch {
    /* fallback below */
  }

  return {
    languageDirective: DEFAULT_LANGUAGE_DIRECTIVE,
    outlines: fallbackOutlines(opts.topic),
  };
}

/**
 * LLM 失败时的固定三页大纲：概念引入 → 核心内容 → 总结应用。
 */
function fallbackOutlines(topic: string): SceneOutline[] {
  return [
    {
      title: `${topic} — 概念引入`,
      description: `介绍 ${topic} 的基本概念与背景`,
      keyPoints: ['定义与直观理解', '为什么重要', '与已学知识的联系'],
      order: 0,
    },
    {
      title: `${topic} — 核心内容`,
      description: `讲解 ${topic} 的主要知识点`,
      keyPoints: ['关键公式或定理', '典型例题思路', '常见误区'],
      order: 1,
    },
    {
      title: `${topic} — 总结与应用`,
      description: `回顾并应用 ${topic}`,
      keyPoints: ['知识脉络回顾', '实际应用场景', '拓展思考'],
      order: 2,
    },
  ];
}
