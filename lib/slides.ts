/**
 * Mini-MAIC — 知识点幻灯片规划（轻量大纲）
 * ↔ OpenMAIC 课程大纲 / requirements-to-outlines 流水线（简化版）
 *
 * ## 职责
 *   上课前将用户主题拆成 3–5 页循序渐进的知识点幻灯片；调用 LLM 生成 JSON 大纲，
 *   失败时回退到规则模板（含勾股定理专用内容）；提供注入 prompt 的格式化与翻页辅助。
 *
 * ## OpenMAIC 映射
 *   - planKnowledgeSlides → 原版 requirements → outlines → slide content 链路的早期大纲步
 *   - fallbackSlides → LLM 不可用时的默认课程结构
 *   - formatSlidesOutline → agent 可见的幻灯片目录摘要
 *
 * ## 与 OpenMAIC 的差异
 *   不生成 PPT canvas 元素与 slide script，仅产出 KnowledgeSlide 轻量结构供旧版 UI/演示。
 */
import { callLLM } from './llm';

/**
 * 单页知识点幻灯片的轻量数据结构（非完整 PPT canvas）。
 *
 * 每页对应一个教学知识点，含标题、导语、标签、核心高亮与要点列表。
 */
export interface KnowledgeSlide {
  id: string;
  title: string;
  /** 一句话导语，显示在标题下方。 */
  summary: string;
  /** 中间图示区左侧标签。 */
  tag: string;
  /** 中间图示区核心内容（公式、定义、关键词）。 */
  highlight: string;
  /** 2–4 条要点，显示在幻灯片底部。 */
  bullets: string[];
}

const MIN_SLIDES = 3;
const MAX_SLIDES = 5;

/**
 * 调用 LLM 将主题拆成 3–5 个循序渐进的知识点幻灯片。
 *
 * 解析模型返回的 JSON 数组并规范化字段；LLM 失败或页数不足时调用 fallbackSlides。
 *
 * @param topic - 用户输入的学习主题
 * @param signal - 可选 AbortSignal，用于取消进行中的 LLM 请求
 */
export async function planKnowledgeSlides(
  topic: string,
  signal?: AbortSignal,
): Promise<KnowledgeSlide[]> {
  const system = `你是课程设计助手。把学习主题拆成 ${MIN_SLIDES}–${MAX_SLIDES} 页循序渐进的幻灯片，每页一个知识点。
要求：
- 从浅入深：引入/定义 → 核心 → 推导或例题 → 应用 → 总结
- title：知识点标题（≤14字）
- summary：一句话概括本页（≤50字）
- tag：2–4字标签（如「定义」「公式」「例题」）
- highlight：本页最核心的一条公式/定义/关键词（≤30字，可含 Unicode 上标如 a²+b²=c²）
- bullets：2–4 条具体要点，每条≤40字，要有实质内容，不要空泛

只输出 JSON 数组，不要 markdown 或其它文字：
[{"title":"...","summary":"...","tag":"...","highlight":"...","bullets":["...","..."]}]`;

  try {
    const text = await callLLM({
      system,
      prompt: `主题：${topic.trim()}`,
      signal,
    });
    const parsed = parseSlidesJson(text);
    if (parsed.length >= MIN_SLIDES) return normalizeSlides(parsed, topic);
  } catch (err) {
    console.warn('[slides] LLM plan failed, using fallback', err);
  }
  return fallbackSlides(topic);
}

function parseSlidesJson(
  text: string,
): Array<{
  title?: string;
  summary?: string;
  tag?: string;
  highlight?: string;
  bullets?: unknown;
}> {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start === -1 || end <= start) return [];
  try {
    const arr = JSON.parse(text.slice(start, end + 1));
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function normalizeSlides(
  raw: Array<{
    title?: string;
    summary?: string;
    tag?: string;
    highlight?: string;
    bullets?: unknown;
  }>,
  topic: string,
): KnowledgeSlide[] {
  return raw.slice(0, MAX_SLIDES).map((item, i) => {
    const bullets = Array.isArray(item.bullets)
      ? item.bullets.filter((b): b is string => typeof b === 'string' && b.trim().length > 0).slice(0, 4)
      : [];
    return {
      id: `slide-${i}`,
      title: (item.title || `${topic} · 第${i + 1}部分`).trim(),
      summary: (item.summary || '').trim() || `关于「${topic}」的第 ${i + 1} 个知识点`,
      tag: (item.tag || `要点${i + 1}`).trim(),
      highlight: (item.highlight || item.summary || topic).trim(),
      bullets: bullets.length
        ? bullets
        : [`掌握本页关于「${topic}」的核心内容`, '结合例子理解，不要死记'],
    };
  });
}

/**
 * LLM 不可用或解析失败时的默认幻灯片大纲。
 *
 * 对「勾股/毕达哥拉斯」主题返回专用 5 页课程；其余主题返回通用 4 页结构。
 *
 * @param topic - 课程主题，用于填充标题与要点占位文案
 */
export function fallbackSlides(topic: string): KnowledgeSlide[] {
  if (/勾股|毕达哥拉斯/.test(topic)) {
    return [
      {
        id: 'slide-0',
        title: '直角三角形',
        summary: '认识直角三角形的构成，明确直角边与斜边。',
        tag: '定义',
        highlight: '直角所对的边 = 斜边 c',
        bullets: [
          '直角三角形：有一个角是 90°',
          '两条直角边习惯记作 a、b',
          '斜边是最长的那条边，记作 c',
        ],
      },
      {
        id: 'slide-1',
        title: '勾股定理',
        summary: '直角三角形三边满足的核心数量关系。',
        tag: '公式',
        highlight: 'a² + b² = c²',
        bullets: [
          '只适用于直角三角形',
          '已知两边可求第三边',
          '是几何与代数之间的桥梁',
        ],
      },
      {
        id: 'slide-2',
        title: '经典例题',
        summary: '用 3-4-5 三角形验证并熟练套用公式。',
        tag: '例题',
        highlight: '3² + 4² = 5²',
        bullets: [
          '例：a=3, b=4，则 c=5',
          '计算：9 + 16 = 25，开方得 5',
          '可用来检验一组数能否构成直角三角形',
        ],
      },
      {
        id: 'slide-3',
        title: '逆定理与应用',
        summary: '判断直角三角形，并解决简单实际问题。',
        tag: '应用',
        highlight: '若 a²+b²=c² → 直角三角形',
        bullets: [
          '逆定理：等式成立则该三角形含直角',
          '应用：求距离、建坐标、测高度',
          '易错：非直角三角形不能直接用',
        ],
      },
      {
        id: 'slide-4',
        title: '本节小结',
        summary: '串联定义、公式、例题与应用。',
        tag: '总结',
        highlight: '记公式 · 会代入 · 验直角',
        bullets: [
          '先确认是直角三角形',
          '分清直角边 a、b 与斜边 c',
          '计算后检查单位与合理性',
        ],
      },
    ];
  }

  return [
    {
      id: 'slide-0',
      title: `${topic} · 引入`,
      summary: `为什么要学「${topic}」，它解决什么问题。`,
      tag: '引入',
      highlight: topic,
      bullets: [`「${topic}」在生活中的实例`, '本节课的学习目标与顺序'],
    },
    {
      id: 'slide-1',
      title: `${topic} · 核心概念`,
      summary: `掌握「${topic}」的关键术语与基本性质。`,
      tag: '概念',
      highlight: '核心定义',
      bullets: ['关键术语与符号', '基本性质与适用条件', '与已学知识的联系'],
    },
    {
      id: 'slide-2',
      title: `${topic} · 推导与应用`,
      summary: `理解思路并完成一道典型例题。`,
      tag: '应用',
      highlight: '例题演练',
      bullets: ['分步推导或计算', '常见错误与注意事项'],
    },
    {
      id: 'slide-3',
      title: `${topic} · 小结`,
      summary: `回顾知识框架，明确易错点。`,
      tag: '总结',
      highlight: '知识地图',
      bullets: ['本节课三条最重要结论', '课后可继续思考的问题'],
    },
  ];
}

/**
 * 将幻灯片列表格式化为多行文本大纲，供注入智能体 prompt。
 *
 * @param slides - 全部知识点幻灯片
 * @param currentIndex - 当前页下标，该页行尾标注「← 当前页」
 */
export function formatSlidesOutline(slides: KnowledgeSlide[], currentIndex: number): string {
  const lines = slides.map((s, i) => {
    const mark = i === currentIndex ? ' ← 当前页' : '';
    const bl = s.bullets.map((b) => `      • ${b}`).join('\n');
    return `${i + 1}. ${s.title}${mark}\n   ${s.summary}\n   核心：${s.highlight}\n${bl}`;
  });
  return `共 ${slides.length} 页（当前第 ${currentIndex + 1} 页）:\n${lines.join('\n')}`;
}

/**
 * 判断当前页之后是否还有未讲的幻灯片。
 *
 * @param slides - 全部知识点幻灯片
 * @param currentIndex - 当前页下标（0-based）
 */
export function hasNextSlide(slides: KnowledgeSlide[], currentIndex: number): boolean {
  return currentIndex < slides.length - 1;
}

/**
 * 计算下一页下标；若已是最后一页则保持 currentIndex 不变。
 *
 * @param slides - 全部知识点幻灯片
 * @param currentIndex - 当前页下标（0-based）
 */
export function nextSlideIndex(slides: KnowledgeSlide[], currentIndex: number): number {
  return hasNextSlide(slides, currentIndex) ? currentIndex + 1 : currentIndex;
}
