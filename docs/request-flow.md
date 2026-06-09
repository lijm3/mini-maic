# 请求处理流程

本文说明浏览器开始一节课并发送 `POST /api/chat` 后，代码内部的主要执行路径。

## 流程图

```mermaid
flowchart TD
  A["用户在 app/page.tsx 点击开始"] --> B["start() 重置 UI 状态并创建 AbortController"]
  B --> C["runOneRequest(directorState, signal)"]
  C --> D["fetch POST /api/chat，携带 topic、agentIds、directorState"]

  D --> E["app/api/chat/route.ts POST(req)"]
  E --> F{"JSON body 合法且包含 topic + agentIds？"}
  F -- "否" --> G["返回 400 JSON 错误"]
  F -- "是" --> H["创建 TransformStream 和 SSE writer"]
  H --> I["启动 heartbeat 定时器"]
  H --> J["for await event of orchestrate(body, signal)"]

  J --> K["lib/orchestrator.ts orchestrate()"]
  K --> L["发送 thinking: director"]
  L --> M["decideNextSpeaker() 决定下一位发言者"]
  M --> N{"导演决策结果"}

  N -- "END" --> O["发送 done，返回当前 directorState"]
  N -- "USER / 无 agent" --> P["发送 cue_user，再发送 done"]
  N -- "agentId" --> Q["从 lib/agents.ts 读取 agent 配置"]

  Q --> R["发送 thinking: agent_loading 和 agent_start"]
  R --> S["构造 agent system prompt 与 user prompt"]
  S --> T["streamLLM() 流式返回 JSON 数组文本块"]
  T --> U["parser.ts parseChunk() 增量解析为有序条目"]
  U --> V{"条目类型"}
  V -- "text" --> W["发送 text_delta，并累积 fullText"]
  V -- "action" --> X["校验允许的 action，并发送 action"]
  W --> T
  X --> T
  T --> Y["finalize() 刷新最后的解析结果"]
  Y --> Z["发送 agent_end"]
  Z --> AA["更新 turnCount/history，并发送 done"]

  O --> AB["route.ts 写出 data: <event> SSE 帧"]
  P --> AB
  AA --> AB
  AB --> AC["app/page.tsx 读取 response.body 流"]
  AC --> AD{"SSE 事件类型"}
  AD -- "agent_start" --> AE["新增对话气泡"]
  AD -- "text_delta" --> AF["追加气泡文字，并缓存旁白"]
  AD -- "action" --> AG["先播放缓存旁白，再 executeAction()"]
  AD -- "agent_end" --> AH["刷新剩余旁白"]
  AD -- "cue_user" --> AI["暂停讨论，交还给用户"]
  AD -- "done" --> AJ["保存返回的 directorState"]
  AD -- "error" --> AK["展示错误状态"]
  AG --> AL["action-engine.ts 更新白板或聚光灯"]
  AJ --> AM{"是否继续下一轮？"}
  AM -- "cue_user、无 agent、abort 或达到 MAX_TURNS" --> AN["停止运行"]
  AM -- "否则" --> C
```

## 关键文件

- `app/page.tsx`：发起请求、消费 SSE、缓存旁白、执行动作，并用返回的 `directorState` 驱动下一轮请求。
- `app/api/chat/route.ts`：校验输入，将 `orchestrate()` 产出的事件转换为 SSE 帧。
- `lib/orchestrator.ts`：每次请求执行一轮无状态的“导演到智能体”流程。
- `lib/parser.ts`：把 LLM 流式输出的不完整 JSON 数组解析成有序的文字和动作条目。
- `lib/action-engine.ts`：把解析出的动作映射为客户端 UI 效果。

## 契约总结

每个请求只执行一轮导演决策。服务端不保存会话状态；客户端负责保存最新 `directorState`，并在下一次 `POST /api/chat` 时带回，从而形成多轮课堂讨论。
