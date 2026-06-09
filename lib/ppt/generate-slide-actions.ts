/**
 * Mini-MAIC — Stage2b 讲解脚本生成
 * ↔ OpenMAIC generateSceneActions (slide branch)
 *
 * ## 职责
 *   基于 Stage1 大纲与 Stage2 画布元素，调用 SLIDE_ACTIONS prompt 生成
 *   spotlight/speech 交错脚本；失败时回退 default-slide-script。
 *
 * ## 在流水线中的位置
 *   generate-slide-content 在 canvas 规范化完成后调用；
 *   输出经 validateSlideScript 后写入 CourseSlide.script。
 */

import { callLLM } from '@/lib/llm';
import type { ModelProviderConfig } from '@/lib/model-providers';
import { buildPrompt, PROMPT_IDS } from '@/lib/prompts';
import { AGENTS } from '@/lib/agents';
import type { OutputItem } from '@/lib/types';
import { generateDefaultSlideScript } from './default-slide-script';
import { formatElementsForPrompt } from './format-elements';
import { parseSlideScript } from './parse-actions';
import {
  buildCourseContext,
  formatAgentsForPrompt,
  type SlideGenerationContext,
} from './prompt-formatters';
import { validateSlideScript } from './validate-script';
import type { PPTElement, SceneOutline } from './types';

/** generateSlideScript 可选参数。 */
export interface GenerateSlideScriptOptions {
  languageDirective?: string;
  ctx?: SlideGenerationContext;
  slideIndex?: number;
  totalSlides?: number;
  /** Stage2b 推理生产者 */
  provider?: ModelProviderConfig;
}

/**
 * Stage2b：为单页生成讲解脚本（OutputItem[]）。
 *
 * 流程：formatElements → buildPrompt(SLIDE_ACTIONS) → callLLM → parseSlideScript
 * → validateSlideScript；解析结果少于 2 项或异常时走 default 脚本。
 *
 * @param outline - Stage1 单页大纲
 * @param elements - Stage2 规范化画布元素
 */
export async function generateSlideScript(
  outline: SceneOutline,
  elements: PPTElement[],
  options: GenerateSlideScriptOptions = {},
): Promise<OutputItem[]> {
  const slideIndex = options.slideIndex ?? 0;
  const totalSlides = options.totalSlides ?? 1;

  if (elements.length === 0) {
    return generateDefaultSlideScript(outline, elements, slideIndex, totalSlides);
  }

  const agents = Object.values(AGENTS);
  const elementsText = formatElementsForPrompt(elements);
  const ctx =
    options.ctx ??
    ({
      allTitles: [outline.title],
      pageIndex: slideIndex + 1,
      totalPages: totalSlides,
      previousSpeeches: [],
    } satisfies SlideGenerationContext);

  const prompts = buildPrompt(PROMPT_IDS.SLIDE_ACTIONS, {
    title: outline.title,
    keyPoints: (outline.keyPoints || []).map((p, i) => `${i + 1}. ${p}`).join('\n'),
    description: outline.description,
    elements: elementsText,
    courseContext: buildCourseContext(ctx),
    agents: formatAgentsForPrompt(agents),
    userProfile: '',
    languageDirective: options.languageDirective ?? '',
  });

  if (!prompts) {
    return validateSlideScript(
      generateDefaultSlideScript(outline, elements, slideIndex, totalSlides),
      elements,
    );
  }

  try {
    const raw = await callLLM({
      system: prompts.system,
      prompt: prompts.user,
      provider: options.provider,
    });
    const parsed = parseSlideScript(raw);
    if (parsed.length >= 2) {
      return validateSlideScript(parsed, elements);
    }
  } catch {
    /* fallback below */
  }

  return validateSlideScript(
    generateDefaultSlideScript(outline, elements, slideIndex, totalSlides),
    elements,
  );
}
