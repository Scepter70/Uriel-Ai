/**
 * cloud-llm-engine.ts
 * Engines, tried in order: Groq (key) -> Gemini (key) -> Pollinations (no key).
 * Robust: retries with exponential backoff on rate-limit / network errors so a
 * transient throttle never surfaces as a blank answer.
 */
import type { ChatMessage } from './types';

const GROQ_MODELS = ['llama-3.3-70b-versatile', 'llama-3.2-3b-instruct', 'llama-3.1-8b-instant'];
const GEMINI_MODELS = ['gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-2.5-flash'];

const SYSTEM_PERSONA: ChatMessage = {
  id: 'persona',
  role: 'system',
  content:
    'You are Uriel-AI, a generative AI and multi-agent platform created by Chetachukwu Sixtus Obiorah. ' +
    'You are NOT Nemotron, NOT ChatGPT, NOT any other AI. For greetings/identity reply in ONE sentence. ' +
    'When asked to CREATE/BUILD anything, output a SINGLE complete runnable code block (no fragments). ' +
    'If asked to create a VIDEO or IMAGE, you cannot render binary media; instead give a complete Python ' +
    '(moviepy/ffmpeg) or HTML5-canvas script that generates it, plus one line explaining how to run it.',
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

const withPersona = (m: ChatMessage[]) => (m[0]?.role === 'system' ? m : [SYSTEM_PERSONA, ...m]);
const sanitize = (m: ChatMessage[]) =>
  m.filter((x) => x && x.content && x.content.trim()).map((x) => ({ role: x.role, content: x.content }));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Run fn with retries + exponential backoff; retries on network errors too. */
async function withRetry<T>(fn: () => Promise<T>, tries = 3, base = 900): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      if (i < tries - 1) await sleep(base * Math.pow(2, i));
    }
  }
  throw lastErr;
}

/* ---------- Pollinations (no key) ---------- */
async function pollinationsComplete(messages: ChatMessage[], opts: { signal?: AbortSignal } = {}): Promise<string> {
  const prompt = sanitize(withPersona(messages)).map((m) => `${m.role.toUpperCase()}: ${m.content}`).join('\n\n');
  return withRetry(async () => {
    const res = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}?model=openai`, {
      signal: opts.signal,
    });
    if (!res.ok) throw new Error(`Pollinations ${res.status}`);
    const txt = (await res.text()).trim();
    if (!txt) throw new Error('Pollinations empty');
    return txt;
  });
}

async function pollinationsStream(messages: ChatMessage[], opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const txt = await pollinationsComplete(messages, { signal: opts.signal });
  opts.onToken(txt);
}

/* ---------- Groq (optional key) ---------- */
async function groqComplete(messages: ChatMessage[], key: string, opts: { signal?: AbortSignal } = {}): Promise<string> {
  const clean = sanitize(withPersona(messages));
  return withRetry(async () => {
    for (const model of GROQ_MODELS) {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, messages: clean, temperature: 0.7, max_tokens: 2048 }),
        signal: opts.signal,
      });
      if (res.ok) {
        const d = await res.json();
        return d.choices?.[0]?.message?.content || '';
      }
      if (res.status !== 404) throw new Error(`Groq ${res.status}`);
    }
    throw new Error('Groq model 404');
  });
}

async function streamGroq(messages: ChatMessage[], key: string, opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const clean = sanitize(withPersona(messages));
  await withRetry(async () => {
    for (const model of GROQ_MODELS) {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, messages: clean, stream: true, temperature: 0.7, max_tokens: 2048 }),
        signal: opts.signal,
      });
      if (res.ok) { await readOpenAIStream(res, opts.onToken); return; }
      if (res.status !== 404) throw new Error(`Groq ${res.status}`);
    }
    throw new Error('Groq model 404');
  });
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
  const contents = sanitize(withSys).filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  return withRetry(async () => {
    for (const model of GEMINI_MODELS) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}) }),
        signal: opts.signal,
      });
      if (res.ok) {
        const d = await res.json();
        return d.candidates?.[0]?.content?.parts?.[0]?.text || '';
      }
      if (res.status !== 404) throw new Error(`Gemini ${res.status}`);
    }
    throw new Error('Gemini model 404');
  });
}

async function streamGemini(messages: ChatMessage[], key: string, opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const withSys = withPersona(messages);
  const system = withSys.find((m) => m.role === 'system')?.content;
  const contents = sanitize(withSys).filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  await withRetry(async () => {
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
    throw new Error('Gemini model 404');
  });
}

/* ---------- PUBLIC ---------- */
export async function cloudComplete(messages: ChatMessage[], opts: { signal?: AbortSignal } = {}): Promise<string> {
  const { groq, gemini } = getStoredKeys();
  if (groq) { try { return await groqComplete(messages, groq, opts); } catch { /* next */ } }
  if (gemini) { try { return await geminiComplete(messages, gemini, opts); } catch { /* next */ } }
  return await pollinationsComplete(messages, opts);
}

export async function streamCloudChat(history: ChatMessage[], opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const { groq, gemini } = getStoredKeys();
  if (groq) { try { await streamGroq(history, groq, opts); return; } catch { /* next */ } }
  if (gemini) { try { await streamGemini(history, gemini, opts); return; } catch { /* next */ } }
  await pollinationsStream(history, opts);
}
