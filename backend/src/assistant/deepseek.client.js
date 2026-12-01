// Minimal client for DeepSeek's OpenAI-compatible Chat Completions API.
import { env } from '../config/env.js';
import { HttpError } from '../lib/errors.js';

const HINTS = {
  401: 'DeepSeek API key rejected (check DEEPSEEK_API_KEY)',
  402: 'DeepSeek account has no balance left',
  429: 'DeepSeek rate limit reached, try again in a moment',
};

/**
 * One chat completion. Returns the assistant message:
 * { role: 'assistant', content: string|null, tool_calls?: [{ id, function: { name, arguments } }] }
 */
export async function chatCompletion({ messages, tools }) {
  let res;
  try {
    res = await fetch(`${env.DEEPSEEK_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.DEEPSEEK_API_KEY}` },
      body: JSON.stringify({
        model: env.DEEPSEEK_MODEL,
        messages,
        ...(tools?.length ? { tools, tool_choice: 'auto' } : {}),
        temperature: 0.2,
      }),
      signal: AbortSignal.timeout(env.DEEPSEEK_TIMEOUT_MS),
    });
  } catch (err) {
    throw new HttpError(502, `DeepSeek unreachable: ${err.name === 'TimeoutError' ? 'timeout' : err.message}`);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new HttpError(502, HINTS[res.status] ?? `DeepSeek error ${res.status}`, body.slice(0, 300));
  }
  const data = await res.json();
  const message = data.choices?.[0]?.message;
  if (!message) throw new HttpError(502, 'DeepSeek returned no answer');
  return message;
}
