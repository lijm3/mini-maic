/**
 * Mini-MAIC — 提示词系统公共入口
 * ↔ OpenMAIC lib/prompts/index.ts
 *
 * ## 职责
 *   统一导出提示词类型、加载/组装函数与 PROMPT_IDS 常量；
 *   供 agent-prompts、PPT 生成管线与 API 路由引用，避免直接访问 loader 内部。
 *
 * ## OpenMAIC 映射
 *   - PROMPT_IDS → 与原版模板目录名一一对应的 PromptId 枚举
 *   - re-export loader → loadPrompt / buildPrompt / interpolateVariables 等
 *
 * ## 与 OpenMAIC 的差异
 *   模板子集较少（无完整 OpenMAIC 全部 prompt 类型）；SnippetId 在 types.ts 中单独声明。
 */
import type { PromptId } from './types';

export type { PromptId, SnippetId, LoadedPrompt } from './types';

export {
  loadPrompt,
  loadSnippet,
  buildPrompt,
  interpolateVariables,
  processSnippets,
  processConditionalBlocks,
} from './loader';

/** 本仓库已实现的提示词模板 id，与 lib/prompts/templates/<id>/ 目录对应。 */
export const PROMPT_IDS = {
  REQUIREMENTS_TO_OUTLINES: 'requirements-to-outlines',
  SLIDE_CONTENT: 'slide-content',
  SLIDE_ACTIONS: 'slide-actions',
  AGENT_SYSTEM: 'agent-system',
  AGENT_SYSTEM_WB_TEACHER: 'agent-system-wb-teacher',
  AGENT_SYSTEM_WB_ASSISTANT: 'agent-system-wb-assistant',
  AGENT_SYSTEM_WB_STUDENT: 'agent-system-wb-student',
  DIRECTOR: 'director',
} as const satisfies Record<string, PromptId>;
