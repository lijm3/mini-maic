# 仓库贡献指南

## 项目结构与模块组织

这是一个小型 Next.js/React TypeScript 项目。`app/page.tsx` 是课堂 UI、SSE 消费端、播放节奏控制和多轮请求循环。`app/api/chat/route.ts` 提供 `POST /api/chat` SSE 接口。核心逻辑放在 `lib/`：`orchestrator.ts` 负责导演决策与事件流，`parser.ts` 增量解析 LLM 输出的 JSON 数组，`action-engine.ts` 执行白板、聚光灯和语音动作，`types.ts` 定义请求、事件、智能体和动作类型。项目文档放在 `docs/`，其中 `docs/quickstart.md` 是快速启动说明。

## 构建、测试与开发命令

本仓库使用 pnpm，锁文件是 `pnpm-lock.yaml`。

```bash
pnpm install       # 安装依赖
pnpm dev           # 启动开发服务：http://localhost:3001
pnpm build         # 生产构建
pnpm start         # 启动生产构建，端口 3001
pnpm typecheck     # 执行 tsc --noEmit 类型检查
```

本地调用模型前，复制 `.env.local.example` 为 `.env.local`，并设置 `OPENAI_API_KEY`。如使用兼容 OpenAI 的其他服务，可再配置 `OPENAI_BASE_URL` 和 `MINI_MAIC_MODEL`。

## 代码风格与命名约定

代码使用 TypeScript 严格模式。共享契约优先使用明确的 `interface` 导出，事件和动作命名必须与 `lib/types.ts` 保持一致，例如 `text_delta`、`wb_draw_text`、`spotlight`。TS/TSX 使用两空格缩进，保留现有单引号 import 风格。跨顶层目录导入时优先使用 `@/*` 路径别名。

## 测试指南

当前仓库没有测试框架，也没有 `test` 脚本。提交前至少运行 `pnpm typecheck`。如果改动了交互、SSE、解析器或动作执行逻辑，还应运行 `pnpm dev`，在浏览器中完成一次课堂流程验证。若新增测试，请让测试靠近被测模块，并同步在 `package.json` 中补充测试命令。

## 提交与 Pull Request 规范

当前 Git 历史使用 Conventional Commit 风格，例如 `feat: initial Mini-MAIC ...`。后续提交继续使用 `feat:`、`fix:`、`docs:`、`chore:` 等简短前缀。PR 应包含变更说明、影响的文件或流程、验证步骤；涉及 UI 的改动需要附截图，关联 issue 时请在描述中链接。

## Agent 专用说明

保持改动小而聚焦，优先服务这个“学习版 OpenMAIC 核心复刻”的目标。除非能直接说明架构映射或学习价值，否则不要引入大型框架或无关抽象。
