/**
 * cloud-llm-engine.ts
 * FREE, no-card providers: Groq (primary) + Google Gemini (backup).
 * NO keys are embedded in this file (security). Keys come from
 * ⚙️ Settings → Save Keys (localStorage), checked under multiple names
 * for compatibility.
 */
import type { ChatMessage } from './types';

const GEMINI_MODEL = 'gemini-1.5-flash';
const GROQ_MODELS = ['llama-3.1-8b-instant', 'llama-3.3-70b-versatile'];

const SYSTEM_PERSONA: ChatMessage = {
  id: 'persona',
  role: 'system',
  content:
    'You are Uriel-AI, a helpful assistant created by Chetachukwu Sixtus Obiorah. ' +
    'For greetings and simple identity questions (e.g. "what is your name?", "who are you?"), ' +
    'reply in ONE or TWO short sentences only. Do not write code or long explanations unless asked.',
  createdAt: Date.now(),
};

/** Reads keys from localStorage, checking both current and legacy names. */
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

/** Non-streaming completion (agent pipeline). */
export async function cloudComplete(
  messages: ChatMessage[],
  opts: { signal?: AbortSignal } = {}
): Promise<string> {
  const { groq, gemini } = getStoredKeys();
  if (!groq && !gemini) {
    throw new Error(
      'No API key saved. Open ⚙️ Settings, paste your new Groq or Gemini key, and click "Save Keys".'
    );
  }
  const allMessages =
    messages[0]?.role === 'system' ? messages : [SYSTEM_PERSONA, ...messages];

  if (groq) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${groq}` },
      body: JSON.stringify({ model: GROQ_MODELS[0], messages: allMessages, temperature: 0.7, max_tokens: 1024 }),
      signal: opts.signal,
    });
    if (res.ok) {
      const data = await res.json();
      return data.choices?.[0]?.message?.content || '';
    }
    if (res.status === 401) throw new Error('Groq key rejected (401) — paste your NEW key in Settings and Save Keys.');
    if (res.status !== 404) throw new Error(`Groq error ${res.status}`);
  }

  if (gemini) {
    const system = allMessages.find((m) => m.role === 'system')?.content;
    const contents = allMessages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${gemini}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}) }),
        signal: opts.signal,
      }
    );
    if (res.ok) {
      const data = await res.json();
      return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    }
    if (res.status === 400 || res.status === 403) throw new Error('Gemini key rejected — paste your NEW key in Settings and Save Keys.');
    throw new Error(`Gemini error ${res.status}`);
  }

  throw new Error('No API key saved. Open ⚙️ Settings and click "Save Keys".');
}

/** Streaming chat (normal messages). */
export async function streamCloudChat(
  history: ChatMessage[],
  opts: { onToken: (t: string) => void; signal: AbortSignal }
): Promise<void> {
  const { groq, gemini } = getStoredKeys();
  if (!groq && !gemini) {
    throw new Error(
      'No API key saved. Open ⚙️ Settings, paste your new Groq or Gemini key, and click "Save Keys".'
    );
  }
  const messages = history[0]?.role === 'system' ? history : [SYSTEM_PERSONA, ...history];

  if (groq) {
    try {
      await streamGroq(messages, groq, opts);
      return;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!msg.includes('404')) throw e;
    }
  }
  if (gemini) {
    await streamGemini(messages, gemini, opts);
    return;
  }
  throw new Error('No API key saved. Open ⚙️ Settings and click "Save Keys".');
}

async function streamGroq(
  messages: ChatMessage[],
  key: string,
  opts: { onToken: (t: string) => void; signal: AbortSignal }
) {
  for (const model of GROQ_MODELS) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages, stream: true, temperature: 0.7, max_tokens: 1024 }),
      signal: opts.signal,
    });
    if (res.status === 404) continue;
    if (res.status === 401) throw new Error('Groq key rejected (401) — paste your NEW key in Settings and Save Keys.');
    if (!res.ok) throw new Error(`Cloud provider error ${res.status}`);
    await readOpenAIStream(res, opts.onToken);
    return;
  }
  throw new Error('Cloud provider error 404');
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

async function streamGemini(
  messages: ChatMessage[],
  key: string,
  opts: { onToken: (t: string) => void; signal: AbortSignal }
) {
  const system = messages.find((m) => m.role === 'system')?.content;
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:streamGenerateContent?alt=sse&key=${key}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}) }),
      signal: opts.signal,
    }
  );
  if (res.status === 400 || res.status === 403) throw new Error('Gemini key rejected — paste your NEW key in Settings and Save Keys.');
  if (!res.ok) throw new Error(`Cloud provider error ${res.status}`);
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
}
