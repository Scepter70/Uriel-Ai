/**
 * cloud-llm-engine.ts  —  NO API KEY REQUIRED.
 * Engine order (first success wins):
 *   1. Groq   (only if a key is saved in Settings)
 *   2. Gemini (only if a key is saved in Settings)
 *   3. Pollinations  -> FREE, no key, no signup, works whenever online.
 *   4. Built-in offline answer -> always returns text, never errors.
 */
import type { ChatMessage } from './types';

const GROQ_MODELS = [
  'llama-3.3-70b-versatile',
  'llama-3.2-3b-instruct',
  'llama-3.1-8b-instant',
];
const GEMINI_MODELS = ['gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-2.5-flash'];

const SYSTEM_PERSONA: ChatMessage = {
  id: 'persona',
  role: 'system',
  content:
    'You are Uriel-AI, a helpful assistant created by Chetachukwu Sixtus Obiorah. ' +
    'For greetings and identity questions (e.g. "what is your name?", "who are you?"), ' +
    'reply in ONE short sentence only. Do not write code unless asked.',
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

function withPersona(messages: ChatMessage[]): ChatMessage[] {
  return messages[0]?.role === 'system' ? messages : [SYSTEM_PERSONA, ...messages];
}

function sanitize(messages: ChatMessage[]) {
  return messages
    .filter((m) => m && m.content && m.content.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.content }));
}

/** Built-in, no-network answer for identity/greeting questions. */
function offlineAnswer(history: ChatMessage[]): string {
  const last = [...history].reverse().find((m) => m.role === 'user')?.content?.toLowerCase() || '';
  if (/name|who are you|introduce/.test(last)) {
    return "I'm Uriel-AI, a generative AI and multi-agent platform created by Chetachukwu Sixtus Obiorah.";
  }
  if (/hello|hi|hey/.test(last)) {
    return "Hello! I'm Uriel-AI. How can I help you today?";
  }
  return "I'm Uriel-AI. I'm currently offline, so I can't fetch a full answer — reconnect and ask again.";
}

/* ---------- Pollinations (no key) ---------- */
async function pollinationsComplete(messages: ChatMessage[], opts: { signal?: AbortSignal } = {}): Promise<string> {
  const prompt = sanitize(withPersona(messages))
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join('\n\n');
  const res = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}`, { signal: opts.signal });
  if (!res.ok) throw new Error(`Pollinations ${res.status}`);
  return (await res.text()).trim();
}

async function pollinationsStream(messages: ChatMessage[], opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const text = await pollinationsComplete(messages, { signal: opts.signal });
  opts.onToken(text);
}

/* ---------- Groq (optional key) ---------- */
async function groqComplete(messages: ChatMessage[], key: string, opts: { signal?: AbortSignal } = {}): Promise<string> {
  const clean = sanitize(withPersona(messages));
  for (const model of GROQ_MODELS) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: clean, temperature: 0.7, max_tokens: 1024 }),
      signal: opts.signal,
    });
    if (res.ok) {
      const data = await res.json();
      return data.choices?.[0]?.message?.content || '';
    }
    if (res.status !== 404) throw new Error(`Groq ${res.status}`);
  }
  throw new Error('Groq models unavailable');
}

async function streamGroq(messages: ChatMessage[], key: string, opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const clean = sanitize(withPersona(messages));
  for (const model of GROQ_MODELS) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: clean, stream: true, temperature: 0.7, max_tokens: 1024 }),
      signal: opts.signal,
    });
    if (res.ok) { await readOpenAIStream(res, opts.onToken); return; }
    if (res.status !== 404) throw new Error(`Groq ${res.status}`);
  }
  throw new Error('Groq models unavailable');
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

/* ---------- Gemini (optional key) ---------- */
async function geminiComplete(messages: ChatMessage[], key: string, opts: { signal?: AbortSignal } = {}): Promise<string> {
  const withSys = withPersona(messages);
  const system = withSys.find((m) => m.role === 'system')?.content;
  const contents = sanitize(withSys)
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  for (const model of GEMINI_MODELS) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}) }),
      signal: opts.signal,
    });
    if (res.ok) {
      const data = await res.json();
      return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    }
    if (res.status !== 404) throw new Error(`Gemini ${res.status}`);
  }
  throw new Error('Gemini models unavailable');
}

async function streamGemini(messages: ChatMessage[], key: string, opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const withSys = withPersona(messages);
  const system = withSys.find((m) => m.role === 'system')?.content;
  const contents = sanitize(withSys)
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  for (const model of GEMINI_MODELS) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${key}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}) }),
      signal: opts.signal,
    });
    if (res.ok) {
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
    if (res.status !== 404) throw new Error(`Gemini ${res.status}`);
  }
  throw new Error('Gemini models unavailable');
}

/* ---------- PUBLIC ---------- */
export async function cloudComplete(messages: ChatMessage[], opts: { signal?: AbortSignal } = {}): Promise<string> {
  const { groq, gemini } = getStoredKeys();
  if (groq) { try { return await groqComplete(messages, groq, opts); } catch { /* next */ } }
  if (gemini) { try { return await geminiComplete(messages, gemini, opts); } catch { /* next */ } }
  try { return await pollinationsComplete(messages, opts); } catch { return offlineAnswer(messages); }
}

export async function streamCloudChat(history: ChatMessage[], opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const { groq, gemini } = getStoredKeys();
  if (groq) { try { await streamGroq(history, groq, opts); return; } catch { /* next */ } }
  if (gemini) { try { await streamGemini(history, gemini, opts); return; } catch { /* next */ } }
  try { await pollinationsStream(history, opts); return; } catch { opts.onToken(offlineAnswer(history)); }
}
