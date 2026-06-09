/**
 * Mini-MAIC — Next.js 配置
 *
 * 本项目刻意保持最小配置：无 transpilePackages、无 rewrites、无 env 注入。
 *
 * 对比 OpenMAIC：
 *   原版 next.config.ts 需要 `transpilePackages` 编译 workspace 内的
 *   mathml2omml / pptxgenjs 等包；Mini-MAIC 无 monorepo 依赖，故留空。
 *
 * 环境变量：
 *   LLM 相关配置由 `lib/env-local.ts` + `lib/llm.ts` 在运行时读取，
 *   不在此文件声明 `env: {}`（避免暴露到客户端 bundle）。
 */

import type { NextConfig } from 'next';

/**
 * Next.js 运行时配置对象。
 *
 * 当前为空对象，表示使用框架默认行为：
 *   - 无自定义 webpack / turbopack 规则
 *   - 无 rewrites / redirects / headers
 *   - 无 `env` 注入（LLM 密钥仅在服务端 `lib/llm.ts` 读取）
 */
const nextConfig: NextConfig = {};

/** 导出给 Next.js 构建与 dev 服务器加载。 */
export default nextConfig;
