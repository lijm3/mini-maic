# Mini-MAIC

A **from-scratch, ~700-line learning clone** of [OpenMAIC](https://github.com/THU-MAIC/OpenMAIC)'s core idea:
turn a topic into a **live, multi-agent classroom** where AI teachers and students
*speak, draw on a whiteboard, and spotlight slides* — all streamed to the browser.

It exists to **teach the architecture by rebuilding it small**. Every file maps
1:1 to a real OpenMAIC file (see the table below), so you can read this, then open
the original and recognize exactly what you're looking at. It deliberately drops
the 9.7-万-line surface (canvas editor, 28 action types, generation pipeline, PPTX
export, i18n, 94 deps) and keeps only the spine.

> **Clean-room & licensing.** This is written from concepts, not copied from
> OpenMAIC's (AGPL-3.0) source — so it's your own independent project. If you later
> port real OpenMAIC code in, that code stays AGPL.

---

## Quick start

```bash
cp .env.local.example .env.local     # then fill in ONE OpenAI-compatible API key
pnpm install
pnpm dev                              # http://localhost:3001
```

`.env.local` needs `OPENAI_API_KEY`. To use a non-OpenAI endpoint (DeepSeek, Qwen,
Kimi, Ollama…), also set `OPENAI_BASE_URL` and `MINI_MAIC_MODEL`. Then open
:3001, type a topic (e.g. 勾股定理), and hit **开始上课**.

> Tip: browsers gate audio until your first click, so TTS may be silent on the very
> first run — playback still paces correctly by reading-time estimate.

---

## What happens when you click "开始上课"

```
 Browser (app/page.tsx)                         Server (app/api/chat/route.ts)
 ─────────────────────────                      ──────────────────────────────
 POST /api/chat {topic, agentIds, directorState} ───────────────►
                                                 orchestrate()  (lib/orchestrator.ts)
                                                   1. director: pick next speaker
                                                   2. agent: streamLLM → JSON array
                                                   3. parse incrementally (parser.ts)
        ◄───────────── SSE: data: {type:"thinking"|"agent_start"|
                              "text_delta"|"action"|"agent_end"|"done"} \n\n
 consume + PACE playback:
   text_delta → bubble (instant)
   action     → speak buffered narration, then run via action-engine.ts
                 · wb_draw_text  (synchronous: await render)
                 · spotlight     (fire-and-forget: auto-clear)
   done       → got new directorState
 if not ended → POST again with directorState  ───►  (next turn)
```

The server runs **one director→agent cycle per request** and is fully stateless;
the **client loops**, re-POSTing with the accumulated `directorState`, until the
director says END or cues the user. That is OpenMAIC's exact contract.

---

## 1:1 file map (this repo ↔ OpenMAIC)

| Mini-MAIC | OpenMAIC | The lesson |
|---|---|---|
| `lib/types.ts` | `lib/types/action.ts`, `lib/types/chat.ts`, `lib/orchestration/registry/types.ts` | the **action vocabulary** is the LLM↔UI contract; the SSE event union |
| `lib/agents.ts` | `lib/orchestration/registry/store.ts`, `registry/types.ts` | `AgentConfig`; role → allowed actions |
| `lib/llm.ts` | `lib/ai/llm.ts`, `lib/ai/providers.ts` | one funnel for all LLM calls; OpenAI-compatible adapter |
| `lib/prompts.ts` | `lib/orchestration/prompt-builder.ts`, `tool-schemas.ts`, `director-prompt.ts` | how you **teach an LLM to emit typed actions**; the director decision |
| `lib/parser.ts` | `lib/orchestration/stateless-generate.ts` | **incremental** structured-output streaming with `partial-json` |
| `lib/orchestrator.ts` | `lib/orchestration/director-graph.ts` | the multi-agent loop; single-round + event streaming |
| `lib/action-engine.ts` | `lib/action/engine.ts` | the playback execution layer; **sync vs fire-and-forget** |
| `app/api/chat/route.ts` | `app/api/chat/route.ts` | the **SSE** server (`TransformStream`, `data:` lines, heartbeat) |
| `app/page.tsx` | `components/stage/*` + `lib/playback/engine.ts` | the consumer that **paces playback** |

---

## Suggested learning path (read each Mini-MAIC file, then its OpenMAIC twin)

1. **Types** — `lib/types.ts` → `action.ts`, `chat.ts`. *Agents emit typed actions, not just text. That vocabulary is everything.*
2. **LLM + prompt + parser** — `lib/llm.ts`, `lib/prompts.ts`, `lib/parser.ts` → `llm.ts`, `tool-schemas.ts`, `stateless-generate.ts`. *Structured output is done by prompting for a JSON array and parsing it incrementally — NOT tool-calling / `generateObject`.*
3. **Orchestrator + SSE** — `lib/orchestrator.ts`, `app/api/chat/route.ts` → `director-graph.ts`, `app/api/chat/route.ts`. *Director loop + Server-Sent Events.*
4. **Action engine + player** — `lib/action-engine.ts`, `app/page.tsx` → `action/engine.ts`, `components/stage`. *Two execution modes give the "live classroom" pacing.*
5. **Multi-agent + client loop** — the loop in `app/page.tsx` + `decideNextSpeaker` in `lib/orchestrator.ts` → `director-graph.ts`, `director-prompt.ts`. *Stateless server, client-driven multi-turn.*

---

## Documented divergences (kept small on purpose)

| Here | OpenMAIC | Why |
|---|---|---|
| hand-rolled director loop | LangGraph `StateGraph` | see control flow plainly |
| `useReducer`/`useState` | Zustand stores (`lib/store/*`) | fewer moving parts |
| one `globals.css` | Tailwind 4 | no build config |
| Web Speech API / timed pacing | multi-provider TTS (`lib/audio/*`) | zero setup |
| `partial-json` only | `partial-json` + `jsonrepair` fallback | core idea, less code |
| narration = `text` items online | + `speech` action offline | online path only (type kept for fidelity) |

---

## Growth exercises (each points back into the real codebase)

- **Add an action type** (`wb_draw_shape` or `laser`): extend `lib/types.ts`, the
  prompt vocabulary, and `action-engine.ts`. Compare with `lib/types/action.ts` + `lib/action/engine.ts`.
- **Swap the hand-rolled loop for real LangGraph** (`@langchain/langgraph`):
  rebuild `orchestrator.ts` as a `StateGraph`. Compare with `director-graph.ts`.
- **Swap prompt+parse for `streamObject`** (AI SDK): does robustness improve? what
  do you lose in interleaving? Compare with `stateless-generate.ts`.
- **Add the offline path**: a tiny "generate a Scene of pre-baked actions, then
  replay it" pipeline. Compare with `lib/generation/` + `lib/playback/engine.ts`.
- **Real TTS / user input**: wire `cue_user` to an input box; add a TTS provider.

---

## Layout

```
app/
  layout.tsx  globals.css
  page.tsx                 player UI (consume SSE, pace playback, multi-turn loop)
  api/chat/route.ts        SSE endpoint
lib/
  types.ts                 actions + events + AgentConfig + request/state
  agents.ts                teacher / student configs + role→actions
  llm.ts                   AI SDK call layer (callLLM / streamLLM)
  prompts.ts               agent + director prompts, action vocabulary, decision parse
  parser.ts                incremental JSON-array parser (partial-json)
  orchestrator.ts          hand-rolled director loop (async generator of events)
  action-engine.ts         execute actions: synchronous vs fire-and-forget
```
