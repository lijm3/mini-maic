/**
 * Mini-MAIC — 基于文件的提示词加载与变量插值
 * ↔ OpenMAIC lib/prompts/loader.ts
 *
 * ## 职责
 *   从 lib/prompts/templates 与 snippets 读取 Markdown 模板；展开 {{snippet:...}}、
 *   {{#if ...}} 条件块与 {{var}} 占位符，产出可供 LLM 调用的 system/user 字符串。
 *
 * ## OpenMAIC 映射
 *   - loadSnippet / loadPrompt → 磁盘模板加载与 snippet 内联
 *   - processSnippets / processConditionalBlocks → 模板预处理管线
 *   - interpolateVariables / buildPrompt → 运行时变量注入与最终组装
 *
 * ## 与 OpenMAIC 的差异
 *   使用 Node fs 同步读文件；user.md 可选；对象变量 JSON.stringify 缩进为 2 空格。
 */
import fs from 'fs';
import path from 'path';
import type { LoadedPrompt, PromptId, SnippetId } from './types';

function getPromptsDir(): string {
  return path.join(process.cwd(), 'lib', 'prompts');
}

/**
 * 读取并返回指定 snippet 的 Markdown 正文（已 trim）。
 *
 * @param snippetId - snippets 目录下的文件名（不含 .md）
 * @throws 文件不存在时抛出 Error
 */
export function loadSnippet(snippetId: SnippetId): string {
  const snippetPath = path.join(getPromptsDir(), 'snippets', `${snippetId}.md`);
  try {
    return fs.readFileSync(snippetPath, 'utf-8').trim();
  } catch {
    throw new Error(`Snippet not found: ${snippetId}`);
  }
}

/**
 * 将模板中的 `{{snippet:snippet-id}}` 占位符替换为对应 snippet 文件内容。
 *
 * @param template - 含 snippet 引用的原始模板字符串
 */
export function processSnippets(template: string): string {
  return template.replace(/\{\{snippet:(\w[\w-]*)\}\}/g, (_, snippetId) => {
    return loadSnippet(snippetId as SnippetId);
  });
}

/**
 * 处理模板中的 `{{#if conditionName}}...{{/if}}` 条件块。
 *
 * 当 conditions[conditionName] 为真值时保留块内内容，否则删除整段。
 *
 * @param template - 含条件块的模板字符串
 * @param conditions - 条件名到布尔/值的映射
 */
export function processConditionalBlocks(
  template: string,
  conditions: Record<string, unknown>,
): string {
  return template.replace(
    /\{\{#if (\w+)\}\}([\s\S]*?)\{\{\/if\}\}/g,
    (_, conditionName: string, content: string) => {
      return conditions[conditionName] ? content : '';
    },
  );
}

/**
 * 从 templates/<promptId>/ 加载 system.md 与可选 user.md，并展开内嵌 snippet。
 *
 * @param promptId - 模板目录名
 * @returns LoadedPrompt；目录或 system.md 缺失时返回 null 并打日志
 */
export function loadPrompt(promptId: PromptId): LoadedPrompt | null {
  const promptDir = path.join(getPromptsDir(), 'templates', promptId);

  try {
    const systemPath = path.join(promptDir, 'system.md');
    let systemPrompt = fs.readFileSync(systemPath, 'utf-8').trim();
    systemPrompt = processSnippets(systemPrompt);

    const userPath = path.join(promptDir, 'user.md');
    let userPromptTemplate = '';
    try {
      userPromptTemplate = fs.readFileSync(userPath, 'utf-8').trim();
      userPromptTemplate = processSnippets(userPromptTemplate);
    } catch {
      /* user.md optional */
    }

    return { id: promptId, systemPrompt, userPromptTemplate };
  } catch (error) {
    console.error(`Failed to load prompt ${promptId}:`, error);
    return null;
  }
}

/**
 * 将模板中的 `{{key}}` 占位符替换为 variables 中的值。
 *
 * 未定义的 key 保留原占位符；对象值以 JSON.stringify(..., null, 2) 插入。
 *
 * @param template - 含变量占位符的字符串
 * @param variables - 插值字典
 */
export function interpolateVariables(template: string, variables: Record<string, unknown>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    const value = variables[key];
    if (value === undefined) return match;
    if (typeof value === 'object') return JSON.stringify(value, null, 2);
    return String(value);
  });
}

/**
 * 加载模板并完成条件块与变量插值，产出最终 system/user 提示词对。
 *
 * @param promptId - 模板目录名
 * @param variables - 传入 system 与 user 模板的插值与条件变量
 * @returns `{ system, user }`；加载失败时返回 null
 */
export function buildPrompt(
  promptId: PromptId,
  variables: Record<string, unknown>,
): { system: string; user: string } | null {
  const prompt = loadPrompt(promptId);
  if (!prompt) return null;

  return {
    system: interpolateVariables(
      processConditionalBlocks(prompt.systemPrompt, variables),
      variables,
    ),
    user: interpolateVariables(
      processConditionalBlocks(prompt.userPromptTemplate, variables),
      variables,
    ),
  };
}
