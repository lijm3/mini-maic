/**

 * Mini-MAIC — Stage2 单页幻灯片内容生成

 * ↔ OpenMAIC generateSlideContent

 *

 * ## 职责

 *   将 Stage1 SceneOutline 转为完整 CourseSlide：调用 SLIDE_CONTENT prompt 生成

 *   画布 JSON，经后处理与规范化，再串联 Stage2b 讲解脚本。

 *

 * ## 并发策略

 *   - Stage 2a（画布）：多页可并行，并发数 = INFERENCE_* 槽位数

 *   - Stage 2b（脚本）：必须串行（依赖 previousSpeeches）

 *

 * ## 在流水线中的位置

 *   planOutlines 之后逐页或批量调用；generateAllSlidesFromOutlines 封装并发 Stage2。

 */



import { mapWithConcurrency } from '@/lib/async-pool';

import { callLLM } from '@/lib/llm';

import {

  getInferenceConcurrency,

  getInferenceProvider,

  type ModelProviderConfig,

} from '@/lib/model-providers';

import { buildPrompt, PROMPT_IDS } from '@/lib/prompts';

import { AGENTS } from '@/lib/agents';

import { parseJsonResponse } from './parse-json';

import { normalizeBackground, processSlideElementsFromLLM } from './post-process';
import { buildRichSlideLayout, isSparseSlide } from './slide-layout-fallback';

import { generateSlideScript } from './generate-slide-actions';

import { formatTeacherPersonaForPrompt, buildCourseContext, type SlideGenerationContext } from './prompt-formatters';
import { DEFAULT_SLIDE_THEME } from './theme';

import type { CourseSlide, GeneratedSlideData, PPTElement, SceneOutline, SlideBackground } from './types';

import { CANVAS_HEIGHT, CANVAS_WIDTH, VIEWPORT_RATIO } from './types';



/** generateSlideContent 可选参数，含跨页上下文与媒体开关。 */

export interface GenerateSlideContentOptions {

  languageDirective?: string;

  allTitles?: string[];

  previousSpeeches?: string[];

  assignedImages?: string;

  imageElementEnabled?: boolean;

  generatedImageEnabled?: boolean;

  generatedVideoEnabled?: boolean;

  /** Stage2 推理生产者；未传时由 slot 0 决定 */

  provider?: ModelProviderConfig;

}



/** Stage2a 产物：规范化画布，不含 script。 */

export interface SlideCanvasResult {

  slideIndex: number;

  outline: SceneOutline;

  elements: PPTElement[];

  background: SlideBackground | undefined;

}



export type Stage2ProgressPhase = '2a' | '2b';



export interface GenerateAllSlidesOptions extends GenerateSlideContentOptions {

  onProgress?: (

    phase: Stage2ProgressPhase,

    index: number,

    total: number,

    slide?: CourseSlide,

  ) => void;

}



function buildSlideContentPrompts(
  outline: SceneOutline,
  topic: string,
  slideIndex: number,
  totalSlides: number,
  options: GenerateSlideContentOptions,
) {
  const languageDirective = options.languageDirective ?? '';
  const teacherContext = formatTeacherPersonaForPrompt(Object.values(AGENTS));
  const assignedImagesText =
    options.assignedImages ?? '无可用图片，禁止插入任何 image 元素';
  const imageElementEnabled = options.imageElementEnabled ?? false;
  const generatedImageEnabled = options.generatedImageEnabled ?? false;
  const generatedVideoEnabled = options.generatedVideoEnabled ?? false;
  const mediaElementEnabled =
    imageElementEnabled || generatedImageEnabled || generatedVideoEnabled;
  const ctx: SlideGenerationContext = {
    allTitles: options.allTitles ?? [outline.title],
    pageIndex: slideIndex + 1,
    totalPages: totalSlides,
    previousSpeeches: options.previousSpeeches ?? [],
  };
  const courseContext = buildCourseContext(ctx);

  return buildPrompt(PROMPT_IDS.SLIDE_CONTENT, {
    title: outline.title,
    description: outline.description,
    keyPoints: (outline.keyPoints || []).map((p, i) => `${i + 1}. ${p}`).join('\n'),
    elements: '（根据要点自动生成）',
    assignedImages: assignedImagesText,
    canvas_width: CANVAS_WIDTH,
    canvas_height: CANVAS_HEIGHT,
    teacherContext,
    courseContext,
    languageDirective,
    topic,
    imageElementEnabled,
    generatedImageEnabled,
    generatedVideoEnabled,
    mediaElementEnabled,
  });
}



function slideJsonValid(text: string): boolean {
  return text.includes('"elements"') && text.includes('[');
}



/**

 * Stage2a：生成单页画布（不含讲解脚本）。

 */

export async function generateSlideCanvas(

  outline: SceneOutline,

  topic: string,

  slideIndex: number,

  totalSlides: number,

  options: GenerateSlideContentOptions = {},

  provider?: ModelProviderConfig,

): Promise<SlideCanvasResult> {
  const prompts = buildSlideContentPrompts(outline, topic, slideIndex, totalSlides, options);
  if (!prompts) {
    throw new Error('Slide content prompt template not found');
  }

  const runOnce = async (slotProvider: ModelProviderConfig) => {
    const rawText = await callLLM({
      system: prompts.system,
      prompt: prompts.user,
      provider: slotProvider,
      maxOutputTokens: 8192,
      retries: 1,
      validate: slideJsonValid,
    });
    const parsed = parseJsonResponse<GeneratedSlideData>(rawText);
    return processSlideElementsFromLLM(parsed);
  };

  const primary = provider ?? options.provider ?? getInferenceProvider(slideIndex);
  let { elements, background } = await runOnce(primary);

  if (elements.length === 0 || isSparseSlide(elements)) {
    const fallbackProvider = getInferenceProvider(0);
    if (fallbackProvider.id !== primary.id) {
      console.warn(`[stage2a] slide ${slideIndex + 1} empty/sparse, retry ${fallbackProvider.name}`);
      const retry = await runOnce(fallbackProvider);
      if (retry.elements.length > 0 && !isSparseSlide(retry.elements)) {
        elements = retry.elements;
        background = retry.background;
      }
    }
  }

  if (elements.length === 0 || isSparseSlide(elements)) {
    console.warn(`[stage2a] slide ${slideIndex + 1} using rich layout fallback`);
    elements = buildRichSlideLayout(outline, topic, slideIndex, totalSlides);
    background = background ?? { type: 'solid', color: DEFAULT_SLIDE_THEME.backgroundColor };
  }

  return {
    slideIndex,
    outline,
    elements,
    background,
  };
}



function assembleCourseSlide(

  canvas: SlideCanvasResult,

  script: CourseSlide['script'],

): CourseSlide {

  return {

    id: `slide_${canvas.slideIndex}`,

    title: canvas.outline.title,

    description: canvas.outline.description,

    script,

    canvas: {
      viewportSize: CANVAS_WIDTH,
      viewportRatio: VIEWPORT_RATIO,
      elements: canvas.elements,
      background: canvas.background ?? { type: 'solid', color: DEFAULT_SLIDE_THEME.backgroundColor },
      theme: DEFAULT_SLIDE_THEME,
    },

  };

}



function extractSpeechText(slide: CourseSlide): string | undefined {

  const speechText = slide.script

    ?.filter((item) => item.type === 'text' && item.content.trim())

    .map((item) => (item.type === 'text' ? item.content : ''))

    .join(' ');

  return speechText || undefined;

}



/**

 * Stage2：生成单页 CourseSlide（canvas + script）。

 *

 * 单页 API 仍走 2a → 2b 串行；批量场景请用 generateAllSlidesFromOutlines。

 */

export async function generateSlideContent(

  outline: SceneOutline,

  topic: string,

  slideIndex: number,

  totalSlides: number,

  options: GenerateSlideContentOptions = {},

): Promise<CourseSlide> {

  const provider = options.provider ?? getInferenceProvider(0);

  const canvas = await generateSlideCanvas(

    outline,

    topic,

    slideIndex,

    totalSlides,

    options,

    provider,

  );



  const ctx: SlideGenerationContext = {

    allTitles: options.allTitles ?? [outline.title],

    pageIndex: slideIndex + 1,

    totalPages: totalSlides,

    previousSpeeches: options.previousSpeeches ?? [],

  };



  const script = await generateSlideScript(outline, canvas.elements, {

    languageDirective: options.languageDirective,

    ctx,

    slideIndex,

    totalSlides,

    provider,

  });



  return assembleCourseSlide(canvas, script);

}



/**

 * 批量 Stage2：2a 并行 + 2b 串行。

 *

 * 并发数由 `.env.local` 中 INFERENCE_1..N 槽位数量决定。

 */

export async function generateAllSlidesFromOutlines(

  topic: string,

  outlines: SceneOutline[],

  languageDirective: string,

  options: Omit<GenerateAllSlidesOptions, 'languageDirective'> = {},

): Promise<CourseSlide[]> {

  const total = outlines.length;

  const allTitles = options.allTitles ?? outlines.map((o) => o.title);

  const concurrency = getInferenceConcurrency();

  const sharedOptions: GenerateSlideContentOptions = {

    ...options,

    languageDirective,

    allTitles,

  };



  const canvasResults = await mapWithConcurrency(

    outlines,

    concurrency,

    async (outline, index, slot) => {

      const provider = getInferenceProvider(slot);

      const canvas = await generateSlideCanvas(

        outline,

        topic,

        index,

        total,

        sharedOptions,

        provider,

      );

      options.onProgress?.('2a', index, total);

      return canvas;

    },

  );



  const slides: CourseSlide[] = [];

  const previousSpeeches: string[] = [];



  for (let i = 0; i < total; i++) {

    const canvas = canvasResults[i];

    const provider = getInferenceProvider(i % concurrency);

    const script = await generateSlideScript(canvas.outline, canvas.elements, {

      languageDirective,

      ctx: {

        allTitles,

        pageIndex: i + 1,

        totalPages: total,

        previousSpeeches,

      },

      slideIndex: i,

      totalSlides: total,

      provider,

    });



    const slide = assembleCourseSlide(canvas, script);

    slides.push(slide);



    const speechText = extractSpeechText(slide);

    if (speechText) previousSpeeches.push(speechText);



    options.onProgress?.('2b', i, total, slide);

  }



  return slides;

}



/**

 * 顺序生成全部幻灯片（Stage1 planOutlines + Stage2 批量并发）。

 *

 * @param onProgress - 可选进度回调 (index, total, slide)，在 2b 每页完成时触发

 */

export async function generateAllSlides(

  topic: string,

  onProgress?: (index: number, total: number, slide: CourseSlide) => void,

): Promise<{ languageDirective: string; slides: CourseSlide[] }> {

  const { planOutlines } = await import('./plan-outlines');

  const { languageDirective, outlines } = await planOutlines(topic);



  const slides = await generateAllSlidesFromOutlines(topic, outlines, languageDirective, {

    onProgress: (_phase, index, total, slide) => {

      if (slide) onProgress?.(index, total, slide);

    },

  });



  return { languageDirective, slides };

}

