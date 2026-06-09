/**
 * Mini-MAIC — 预生成讲解脚本播放引擎
 * ↔ OpenMAIC playback engine（slide script 顺序执行）
 *
 * ## 职责
 *   顺序遍历 CourseSlide.script 中的 OutputItem：
 *   action → executeAction / playVideo / discussion；text → TTS speak。
 *
 * ## 在流水线中的位置
 *   运行时由 app/page.tsx 在幻灯片展示阶段调用；
 *   依赖 lib/action-engine 的 ActionHandlers 执行聚光灯、激光笔等副作用。
 */

import type { OutputItem } from '@/lib/types';
import { executeAction, type ActionHandlers } from '@/lib/action-engine';

/** discussion action 的参数形状。 */
export interface DiscussionParams {
  topic?: string;
  prompt?: string;
  agentId?: string;
}

/** playSlideScript 入参。 */
export interface PlayScriptOptions {
  script: OutputItem[];
  handlers: ActionHandlers;
  onSpeech?: (text: string) => void;
  onDiscussion?: (params: DiscussionParams) => void | Promise<void>;
  signal?: AbortSignal;
}

/**
 * 按 script 顺序播放讲解：spotlight/laser → speak，discussion 后提前结束。
 *
 * @param opts.script - 预生成的 OutputItem 序列
 * @param opts.handlers - 白板/聚光灯/TTS 等动作处理器
 * @param opts.signal - 外部中止信号（如用户切页）
 */
export async function playSlideScript(opts: PlayScriptOptions): Promise<void> {
  const { script, handlers, onSpeech, onDiscussion, signal } = opts;

  for (const item of script) {
    if (signal?.aborted) break;

    if (item.type === 'action') {
      if (item.name === 'spotlight' || item.name === 'laser') {
        await executeAction(
          {
            actionId: `script_${Date.now()}`,
            actionName: item.name,
            params: item.params ?? {},
          },
          handlers,
        );
      } else if (item.name === 'play_video') {
        const eid = item.params?.elementId;
        if (typeof eid === 'string' && handlers.playVideo) {
          await handlers.playVideo(eid);
        }
      } else if (item.name === 'discussion') {
        // discussion 触发后交还课堂控制权，不再继续本页 script
        await onDiscussion?.({
          topic: String(item.params?.topic ?? ''),
          prompt: item.params?.prompt ? String(item.params.prompt) : undefined,
          agentId: item.params?.agentId ? String(item.params.agentId) : undefined,
        });
        return;
      }
      continue;
    }

    if (item.type === 'text' && item.content.trim()) {
      onSpeech?.(item.content);
      await handlers.speak(item.content);
    }
  }
}
