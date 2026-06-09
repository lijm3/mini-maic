/**
 * Mini-MAIC — 提示词模板与片段类型定义
 * ↔ OpenMAIC lib/prompts/types.ts（子集）
 *
 * ## 职责
 *   声明 PromptId、SnippetId 字符串联合类型及 LoadedPrompt 内存结构，
 *   作为 loader 与 index 之间的类型契约。
 *
 * ## OpenMAIC 映射
 *   PromptId / SnippetId 命名与原版 templates/、snippets/ 文件名一致；
 *   LoadedPrompt 对应从磁盘加载后的 system + user 模板对。
 *
 * ## 与 OpenMAIC 的差异
 *   未包含原版全部 prompt 与 snippet 枚举项，仅覆盖 Mini-MAIC 当前用到的子集。
 */
/** 已实现提示词模板的目录标识，与 templates/<PromptId>/ 对应。 */
export type PromptId =
  | 'requirements-to-outlines'
  | 'slide-content'
  | 'slide-actions'
  | 'agent-system'
  | 'agent-system-wb-teacher'
  | 'agent-system-wb-assistant'
  | 'agent-system-wb-student'
  | 'director';

/** 可嵌入模板的 Markdown 片段标识，与 snippets/<SnippetId>.md 对应。 */
export type SnippetId =
  | 'image-instructions'
  | 'video-instructions'
  | 'media-safety-guidelines'
  | 'slide-image-instructions'
  | 'slide-generated-image-instructions'
  | 'slide-video-instructions'
  | 'speech-guidelines'
  | 'whiteboard-reference';

/** 从磁盘加载并展开 snippet 后的单套提示词模板。 */
export interface LoadedPrompt {
  id: PromptId;
  systemPrompt: string;
  userPromptTemplate: string;
}
