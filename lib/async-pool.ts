/**
 * Mini-MAIC — 有限并发 map
 *
 * 用于 Stage2a：按推理槽位数 N 同时处理 N 页幻灯片内容生成。
 */

/**
 * 对 items 执行 fn，最多 concurrency 个任务并行。
 *
 * @param items - 待处理列表
 * @param concurrency - 最大并行数（通常为 INFERENCE_* 槽位数）
 * @param fn - 处理函数；slot 为 worker 编号 0..concurrency-1，可用于绑定推理 provider
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number, slot: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(concurrency, items.length));
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function worker(slot: number): Promise<void> {
    while (true) {
      const i = nextIndex++;
      if (i >= items.length) break;
      results[i] = await fn(items[i], i, slot);
    }
  }

  await Promise.all(Array.from({ length: limit }, (_, slot) => worker(slot)));
  return results;
}
