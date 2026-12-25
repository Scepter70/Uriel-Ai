/**
 * cloud-llm-engine.ts
 * FREE, no-card providers only: Groq (primary) + Google Gemini (backup).
 * OpenRouter removed.
 *
 * Keys are read from localStorage (set via ⚙️ Settings → Save Keys). If a key
 * is NOT in localStorage (e.g. fresh device / cache cleared), the engine falls
 * back to the DEFAULT_* constants below so the app works on any device without
 * manual saving.
 *
 * ⚠️ This repo is public — anyone can read these defaults. Rotate the keys
 * after testing if you want to keep them private.
 */
import type { ChatMessage } from './types';

// ===== EMBEDDED DEFAULT KEYS =====
const DEFAULT_GROQ_KEY = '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';
const DEFAULT_GEMINI_KEY = 'AQ.Ab8RN6LGr_9lx1UZDtjvvVtuq-23evk0_m2cdHC1qO4kEjxOkA';
const DEFAULT_TAVILY_KEY = 'tvly-1EOg2i-sIfkHNgqr2MtmFB5Z3vXrkhnRBDZ3CVrHTtsqHOp5c';
// ================================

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

/** localStorage value wins; otherwise use the embedded default. */
export function getStoredKeys() {
  const ls = typeof window !== 'undefined';
  return {
    groq: (ls && localStorage.getItem('uriel-groq-key')) || DEFAULT_GROQ_KEY,
    gemini: (ls && localStorage.getItem('uriel-gemini-key')) || DEFAULT_GEMINI_KEY,
    tavily: (ls && localStorage.getItem('uriel-tavily-key')) || DEFAULT_TAVILY_KEY,
  };
}

export function isServerMode(): boolean {
  return false;
}

/** Non-streaming completion (used by the agent pipeline). */
export async function cloudComplete(
  messages: ChatMessage[],
  opts: { signal?: AbortSignal } = {}
): Promise<string> {
  const { groq, gemini } = getStoredKeys();
  const allMessages =
    messages[0]?.role === 'system' ? messages : [SYSTEM_PERSONA, ...messages];

  if (groq) {
    try {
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
    } catch {
      /* fall through to Gemini */
    }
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
  }

  throw new Error('No cloud key found. Open ⚙️ Settings and add a Groq or Gemini key.');
}

export async function streamCloudChat(
  history: ChatMessage[],
  opts: { onToken: (t: string) => void; signal: AbortSignal }
): Promise<void> {
  const { groq, gemini } = getStoredKeys();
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
  throw new Error('No cloud key found. Open ⚙️ Settings, paste a free Groq or Gemini key, then Save Keys.');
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
