/**
 * cloud-llm-engine.ts
 * THREE engines, tried in order, so the app ALWAYS answers when online:
 *   1. Pollinations  -> 100% free, NO API KEY, NO signup. Works out of the box.
 *   2. Groq          -> free key (optional, faster).
 *   3. Google Gemini -> free key (optional, backup).
 *
 * If no keys are saved, Pollinations handles everything. You never have to
 * "Save Keys" for the app to work. Messages are sanitized to { role, content }
 * because Groq returns 400 on extra fields.
 */
import type { ChatMessage } from './types';

const GEMINI_MODELS = ['gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-2.5-flash'];
const GROQ_MODELS = ['llama-3.3-70b-versatile', 'llama-3.2-3b-instruct', 'llama-3.1-8b-instant'];

const SYSTEM_PERSONA: ChatMessage = {
  id: 'persona',
  role: 'system',
  content:
    'You are Uriel-AI, a helpful assistant created by Chetachukwu Sixtus Obiorah. ' +
    'For greetings and simple identity questions (e.g. "what is your name?", "who are you?"), ' +
    'reply in ONE or TWO short sentences only. Do not write code or long explanations unless asked.',
  createdAt: Date.now(),
};

export function getStoredKeys() {
  if (typeof window === 'undefined') return { groq: '', gemini: '', tavily: '' };
  const pick = (...names: string[]) => {
    for (const n of names) {
      const v = localStorage.getItem(n);
      if (v && v.trim()) return v.trim();
    }
    return '';
  };
  return {
    groq: pick('uriel-groq-key', 'groq-api-key', 'groq_key'),
    gemini: pick('uriel-gemini-key', 'gemini-api-key', 'gemini_key'),
    tavily: pick('uriel-tavily-key', 'tavily-api-key', 'tavily_key'),
  };
}

export function isServerMode(): boolean {
  return false;
}

/** Flatten history into one text block for the no-key GET endpoint. */
function flatten(messages: ChatMessage[]): string {
  return messages
    .filter((m) => m.content && m.content.trim())
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join('\n\n');
}

function withPersona(messages: ChatMessage[]): ChatMessage[] {
  return messages[0]?.role === 'system' ? messages : [SYSTEM_PERSONA, ...messages];
}

function sanitize(messages: ChatMessage[]) {
  return messages
    .filter((m) => m && m.content && m.content.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.content }));
}

/* ---------------- POLLINATIONS (no key) ---------------- */

async function pollinationsComplete(
  messages: ChatMessage[],
  opts: { signal?: AbortSignal } = {}
): Promise<string> {
  const prompt = flatten(withPersona(messages));
  const res = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}`, {
    signal: opts.signal,
  });
  if (!res.ok) throw new Error(`Pollinations error ${res.status}`);
  return (await res.text()).trim();
}

async function pollinationsStream(
  messages: ChatMessage[],
  opts: { onToken: (t: string) => void; signal: AbortSignal }
): Promise<void> {
  // Try OpenAI-compatible streaming first.
  try {
    const clean = sanitize(withPersona(messages));
    const res = await fetch('https://text.pollinations.ai/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'openai', messages: clean, stream: true }),
      signal: opts.signal,
    });
    if (res.ok && res.body) {
      await readOpenAIStream(res, opts.onToken);
      return;
    }
  } catch {
    /* fall through to simple GET */
  }
  // Simple no-stream fallback: one shot.
  const text = await pollinationsComplete(messages, { signal: opts.signal });
  opts.onToken(text);
}

/* ---------------- GROQ ---------------- */

async function groqComplete(
  messages: ChatMessage[],
  key: string,
  opts: { signal?: AbortSignal } = {}
): Promise<string> {
  const clean = sanitize(withPersona(messages));
  for (const model of GROQ_MODELS) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: clean, temperature: 0.7, max_tokens: 1024 }),
      signal: opts.signal,
    });
    if (res.status === 404) continue; // model gone, try next
    if (res.ok) {
      const data = await res.json();
      return data.choices?.[0]?.message?.content || '';
    }
    throw new Error(`Groq error ${res.status}`);
  }
  throw new Error('Groq model 404');
}

async function streamGroq(
  clean: { role: string; content: string }[],
  key: string,
  opts: { onToken: (t: string) => void; signal: AbortSignal }
) {
  for (const model of GROQ_MODELS) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: clean, stream: true, temperature: 0.7, max_tokens: 1024 }),
      signal: opts.signal,
    });
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`Groq error ${res.status}`);
    await readOpenAIStream(res, opts.onToken);
    return;
  }
  throw new Error('Groq model 404');
}

async function readOpenAIStream(res: Response, onToken: (t: string) => void) {
  const reader = res.body?.getReader();
  if (!reader) throw new Error('No stream');
  const dec = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const data = t.slice(5).trim();
      if (data === '[DONE]') return;
      try {
        const tok = JSON.parse(data).choices?.[0]?.delta?.content;
        if (tok) onToken(tok);
      } catch { /* skip */ }
    }
  }
}

/* ---------------- GEMINI ---------------- */

async function geminiComplete(
  messages: ChatMessage[],
  key: string,
  opts: { signal?: AbortSignal } = {}
): Promise<string> {
  const withSys = withPersona(messages);
  const system = withSys.find((m) => m.role === 'system')?.content;
  const contents = sanitize(withSys)
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  for (const model of GEMINI_MODELS) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}) }),
        signal: opts.signal,
      }
    );
    if (res.status === 404) continue;
    if (res.ok) {
      const data = await res.json();
      return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    }
    throw new Error(`Gemini error ${res.status}`);
  }
  throw new Error('Gemini model 404');
}

async function streamGemini(
  clean: { role: string; content: string }[],
  key: string,
  opts: { onToken: (t: string) => void; signal: AbortSignal }
) {
  const contents = clean
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const system = clean.find((m) => m.role === 'system')?.content;
  for (const model of GEMINI_MODELS) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${key}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}) }),
        signal: opts.signal,
      }
    );
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`Gemini error ${res.status}`);
    const reader = res.body?.getReader();
    if (!reader) throw new Error('No stream');
    const dec = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        const t = line.trim();
        if (!t.startsWith('data:')) continue;
        try {
          const txt = JSON.parse(t.slice(5).trim())?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (txt) opts.onToken(txt);
        } catch { /* skip */ }
      }
    }
    return;
  }
  throw new Error('Gemini model 404');
}

/* ---------------- PUBLIC API ---------------- */

export async function cloudComplete(
  messages: ChatMessage[],
  opts: { signal?: AbortSignal } = {}
): Promise<string> {
  const { groq, gemini } = getStoredKeys();
  // 1) Groq if key present
  if (groq) {
    try {
      return await groqComplete(messages, groq, opts);
    } catch { /* fall through */ }
  }
  // 2) Gemini if key present
  if (gemini) {
    try {
      return await geminiComplete(messages, gemini, opts);
    } catch { /* fall through */ }
  }
  // 3) Pollinations — no key, always works online.
  return await pollinationsComplete(messages, opts);
}

export async function streamCloudChat(
  history: ChatMessage[],
  opts: { onToken: (t: string) => void; signal: AbortSignal }
): Promise<void> {
  const { groq, gemini } = getStoredKeys();
  if (groq) {
    try {
      await streamGroq(sanitize(withPersona(history)), groq, opts);
      return;
    } catch { /* fall through */ }
  }
  if (gemini) {
    try {
      await streamGemini(sanitize(withPersona(history)), gemini, opts);
      return;
    } catch { /* fall through */ }
  }
  await pollinationsStream(history, opts);
}
