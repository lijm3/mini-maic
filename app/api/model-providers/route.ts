/**
 * Mini-MAIC — 模型生产者配置摘要（脱敏）
 *
 * GET /api/model-providers
 */

import { summarizeProvidersPublic } from '@/lib/model-providers';

export async function GET() {
  return Response.json(summarizeProvidersPublic());
}
