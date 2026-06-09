/**
 * Mini-MAIC — 幻灯片生成 Prompt 上下文构建
 * ↔ OpenMAIC lib/generation/prompt-formatters.ts
 *
 * ## 职责
 *   为 Stage1/Stage2/Stage2b prompt 模板组装课程连贯性上下文、
 *   智能体目录与教师人设段落。
 *
 * ## 在流水线中的位置
 *   plan-outlines、generate-slide-content、generate-slide-actions
 *   构建 buildPrompt 变量时调用。
 */

import type { AgentConfig } from '@/lib/types';

/**
 * 跨页生成时传递的课程位置与历史口播摘要。
 * pageIndex 为 1-based，与 prompt 模板中的「第 N 页」一致。
 */
export interface SlideGenerationContext {
  allTitles: string[];
  pageIndex: number;
  totalPages: number;
  previousSpeeches: string[];
}

/**
 * 构建课程大纲与页码位置说明，注入 SLIDE_CONTENT / SLIDE_ACTIONS prompt。
 *
 * 强调同一堂课内不重复问候、引用前文用「刚才讲到」而非「上节课」。
 */
export function buildCourseContext(ctx?: SlideGenerationContext): string {
  if (!ctx) return '';

  const lines: string[] = [];
  lines.push('Course Outline:');
  ctx.allTitles.forEach((t, i) => {
    const marker = i === ctx.pageIndex - 1 ? ' ← current' : '';
    lines.push(`  ${i + 1}. ${t}${marker}`);
  });

  lines.push('');
  lines.push(
    'IMPORTANT: All pages belong to the SAME class session. Do NOT greet again after the first page. When referencing content from earlier pages, say "we just covered" or "as mentioned on page N" — NEVER say "last class" or "previous session" because there is no previous session.',
  );
  lines.push('');

  if (ctx.pageIndex === 1) {
    lines.push('Position: This is the FIRST page. Open with a greeting and course introduction.');
  } else if (ctx.pageIndex === ctx.totalPages) {
    lines.push('Position: This is the LAST page. Conclude the course with a summary and closing.');
    lines.push('Transition: Continue naturally from the previous page. Do NOT greet or re-introduce.');
  } else {
    lines.push(`Position: Page ${ctx.pageIndex} of ${ctx.totalPages} (middle of the course).`);
    lines.push('Transition: Continue naturally from the previous page. Do NOT greet or re-introduce.');
  }

  if (ctx.previousSpeeches.length > 0) {
    lines.push('');
    lines.push('Previous page speech (for transition reference):');
    const lastSpeech = ctx.previousSpeeches[ctx.previousSpeeches.length - 1];
    lines.push(`  "...${lastSpeech.slice(-150)}"`);
  }

  return lines.join('\n');
}

/**
 * 将课堂智能体列表格式化为 id/name/role 目录，供 script 生成时引用 agentId。
 */
export function formatAgentsForPrompt(agents?: AgentConfig[]): string {
  if (!agents || agents.length === 0) return '';

  const lines = ['Classroom Agents:'];
  for (const a of agents) {
    const personaPart = a.persona ? ` — ${a.persona.split('\n')[0]}` : '';
    lines.push(`- id: "${a.id}", name: "${a.name}", role: ${a.role}${personaPart}`);
  }
  return lines.join('\n');
}

/**
 * 提取教师智能体人设，注入 SLIDE_CONTENT prompt。
 * 明确要求幻灯片正文不出现教师姓名等身份标记。
 */
export function formatTeacherPersonaForPrompt(agents?: AgentConfig[]): string {
  if (!agents || agents.length === 0) return '';

  const teacher = agents.find((a) => a.role === 'teacher');
  if (!teacher?.persona) return '';

  return `Teacher Persona:\nName: ${teacher.name}\n${teacher.persona}\n\nAdapt the content style and tone to match this teacher's personality. IMPORTANT: The teacher's name and identity must NOT appear on the slides — no "Teacher ${teacher.name}'s tips", no "Teacher's message", etc. Slides should read as neutral, professional visual aids.`;
}
