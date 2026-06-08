# 快速入门 (Quick Start)

> **Mini-MAIC** 是从零重写的 OpenMAIC 核心 demo:输入一个主题,AI 老师边讲解、边在白板写字、用聚光灯高亮幻灯片,好奇的同学插话提问,全程经 SSE **流式播放**。
>
> 本文只讲「怎么跑起来 + 第一次怎么用 + 出错怎么办」。想**学架构**,见根目录 [`README.md`](../README.md) 的「学习路径」与「1:1 文件映射表」。

---

## 1. 前置条件

- **Node ≥ 20**(20 / 22 / 24 均可;本项目在 Node 24 上验证通过)
- 包管理器:**pnpm**(推荐)或 **npm** 均可 —— 这是独立项目,无 workspace,不挑包管理器
- 一个 **OpenAI 兼容** 的 API key(OpenAI / DeepSeek / 通义千问 / Kimi / 智谱 / 本地 Ollama …)

---

## 2. 三步跑起来

```bash
cd /Users/lee/AI/mini-maic
cp .env.local.example .env.local     # 然后编辑它,填入你的 key(见第 3 节)
pnpm install                          # 或 npm install
pnpm dev                              # → http://localhost:3001
```

> 没装 pnpm?三选一:`corepack pnpm@10 install`、`npm install`、或先 `corepack enable`。

---

## 3. 填 API key(`.env.local`)

最少**只要一行**(用 OpenAI 时):

```bash
OPENAI_API_KEY=sk-xxxxxxxx
```

用**非 OpenAI 端点**时,再加 `OPENAI_BASE_URL`(端点)和 `MINI_MAIC_MODEL`(模型名):

| 提供方 | `OPENAI_BASE_URL` | `MINI_MAIC_MODEL` |
|---|---|---|
| OpenAI | (留空) | `gpt-4o-mini` |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| 通义千问 | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |
| Kimi / Moonshot | `https://api.moonshot.cn/v1` | `moonshot-v1-8k` |
| 本地 Ollama | `http://localhost:11434/v1` | `llama3.1`(或你已 `ollama pull` 的模型) |

> 改完 `.env.local` 后,**重启 `pnpm dev`** 才生效(env 在服务端启动时读取)。

---

## 4. 第一次使用

1. 打开 <http://localhost:3001>
2. 主题框默认「**勾股定理**」,可改成任何课题
3. 点 **开始上课**

你会依次看到:

- **状态行**:`🎬 导演思考下一个发言者…` → `💬 李老师 发言中…`
- **左上「幻灯片」**:三个可定位元素 —— 标题 / 主图(`img_1`)/ 要点(`point_1`)。老师 `spotlight` 某个元素时,其余变暗、目标高亮,**约 3 秒后自动复原**(fire-and-forget 效果)。
- **左下「白板」**:老师 `wb_draw_text` 写下的文字会浮现。
- **右侧「对话流」**:老师讲、`小问`(学生)插话,文字**逐字流式**出现。
- 一问一答推进,到 **约 8 轮**(`MAX_TURNS`)或导演判定结束(`END` / 把话筒交给用户)后停下。

> 🔊 **关于声音**:浏览器在你首次点击前会屏蔽自动播放,所以**第一次可能没声音**——这正常。播放节奏按「阅读时长」估算,体验不受影响;再次开始通常就有 TTS 了。

---

## 5. 不花钱地自检(可选)

**不填 key 也能验证管线是否通**(会优雅地流出一条 `error` 事件,而非崩溃):

```bash
curl -N -X POST http://localhost:3001/api/chat \
  -H 'content-type: application/json' \
  -d '{"topic":"勾股定理","config":{"agentIds":["teacher","student"]}}'
```

应看到一串 `data:` 事件:`thinking → agent_start → error(提示填 key)→ agent_end → done`。
**填好 key 后**,中间的 `error` 会变成真正的 `text_delta`(讲话)和 `action`(白板/聚光灯)。

---

## 6. 出错排查

| 现象 | 原因 / 解决 |
|---|---|
| `OPENAI_API_KEY is not set` | 没建或没填 `.env.local`;填好后**重启** `pnpm dev` |
| `401` / `invalid api key` | key 不对,或 `OPENAI_BASE_URL` 与该 key 不匹配 |
| `404` / `model not found` | `MINI_MAIC_MODEL` 不是该端点支持的模型名 |
| 端口被占用 | 改 `package.json` 里 dev 脚本的端口,或临时 `pnpm exec next dev -p 3005` |
| 页面有反应但不出字 | 多半是上游 LLM 报错——看 **dev 终端日志**,或先用第 5 节的 curl 看 `error` 事件内容 |
| 没声音 | 正常(见第 4 节);先在页面点一下再开始即可 |
| Ollama 连不上 | 确认 `ollama serve` 在跑、模型已 `ollama pull`、base URL 末尾是 `/v1` |

---

## 7. 常用命令

```bash
pnpm dev          # 开发服务器(:3001)
pnpm build        # 生产构建
pnpm start        # 运行生产构建(:3001)
pnpm typecheck    # tsc --noEmit 类型检查(应零错误)
```

---

## 8. 下一步

- **看懂它怎么实现** → 读 [`README.md`](../README.md) 的「学习路径(5 个 Phase)」+「1:1 文件映射表」:每读一个 `lib/*.ts`,就去翻 OpenMAIC 对应的原文件,对照着理解。
- **动手扩展** → README 末尾的「成长练习」:加 action 类型(`wb_draw_shape`/`laser`)、把手写 director 循环换成真 LangGraph、把「提示+解析」换成 `streamObject`、补离线生成管线、接真 TTS……
