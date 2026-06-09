import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const envPath = path.join(root, '.env.local');

if (!fs.existsSync(envPath)) {
  console.error('Missing .env.local. Copy .env.local.example to .env.local first.');
  process.exitCode = 1;
  process.exit();
}

const env = Object.fromEntries(
  fs
    .readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .filter((line) => /^\s*[A-Z_]+\s*=/.test(line))
    .map((line) => {
      const index = line.indexOf('=');
      return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
    }),
);

const apiKey = env.OPENAI_API_KEY;
const baseURL = (env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
const model = env.MINI_MAIC_MODEL || 'gpt-4o-mini';
const timeoutMs = Number(process.env.LLM_TEST_TIMEOUT_MS || 30_000);

if (!apiKey) {
  console.error('OPENAI_API_KEY is not set in .env.local.');
  process.exitCode = 1;
  process.exit();
}

const input = [
  'System:',
  '你是一个简洁助手。只回复一个 JSON 数组。',
  '',
  'User:',
  '输出 [{"type":"text","content":"模型连通测试成功"}]',
].join('\n');

console.log('LLM test request:', {
  url: `${baseURL}/responses`,
  model,
  apiKeyHint: maskKey(apiKey),
  inputChars: input.length,
  timeoutMs,
});

try {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const response = await fetch(`${baseURL}/responses`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model, input }),
    signal: controller.signal,
  });
  clearTimeout(timeout);

  const raw = await response.text();
  const body = parseJson(raw);
  const text = extractText(body);

  console.log('LLM test response:', {
    status: response.status,
    ok: response.ok,
    textPreview: preview(text || raw),
  });

  if (!response.ok) {
    console.error('LLM test failed:', extractErrorMessage(body) || preview(raw));
    process.exitCode = 1;
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error('LLM test request failed:', message === 'This operation was aborted' ? 'timeout' : message);
  process.exitCode = 1;
}

function parseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function extractErrorMessage(body) {
  if (!isObj(body)) return undefined;
  if (isObj(body.error) && typeof body.error.message === 'string') return body.error.message;
  if (typeof body.message === 'string') return body.message;
  return undefined;
}

function extractText(body) {
  if (typeof body === 'string') return body;
  if (!isObj(body)) return '';
  if (typeof body.output_text === 'string') return body.output_text;
  if (typeof body.text === 'string') return body.text;

  if (Array.isArray(body.output)) {
    const parts = [];
    for (const item of body.output) {
      if (!isObj(item)) continue;
      if (typeof item.content === 'string') {
        parts.push(item.content);
      } else if (Array.isArray(item.content)) {
        for (const part of item.content) {
          if (!isObj(part)) continue;
          if (typeof part.text === 'string') parts.push(part.text);
          if (typeof part.output_text === 'string') parts.push(part.output_text);
        }
      }
    }
    return parts.join('');
  }

  return '';
}

function preview(text) {
  return String(text).replace(/\s+/g, ' ').slice(0, 500);
}

function maskKey(key) {
  if (key.length <= 12) return `<too-short len=${key.length}>`;
  return `${key.slice(0, 6)}...${key.slice(-4)} len=${key.length}`;
}

function isObj(value) {
  return typeof value === 'object' && value !== null;
}
