/**
 * cloud-llm-engine.ts — UPGRADED
 * Forces "Uriel-AI" identity in EVERY request, even when Pollinations tries
 * to say "Nemotron." Uses stronger prompts and better model selection.
 */
import type { ChatMessage } from './types';

const GEMINI_MODELS = ['gemini-2.0-flash', 'gemini-1.5-flash', 'gemini-2.5-flash'];
const GROQ_MODELS = ['llama-3.3-70b-versatile', 'llama-3.2-3b-instruct', 'llama-3.1-8b-instant'];

// STRONG IDENTITY — injected into EVERY message, not just system
const IDENTITY_PREFIX = `You are Uriel-AI, a generative AI and multi-agent platform created by Chetachukwu Sixtus Obiorah. You are NOT Nemotron, NOT ChatGPT, NOT any other AI. Your name is Uriel-AI. You were created by Chetachukwu Sixtus Obiorah. For greetings and identity questions, reply in ONE short sentence. For complex questions, give detailed, helpful answers like a top-tier AI assistant.`;

const SYSTEM_PERSONA: ChatMessage = {
  id: 'persona',
  role: 'system',
  content: IDENTITY_PREFIX,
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

// Force identity by prepending to EVERY user message
function forceIdentity(messages: ChatMessage[]): ChatMessage[] {
  const withSys = messages[0]?.role === 'system' ? messages : [SYSTEM_PERSONA, ...messages];
  // Append identity reminder to the last user message
  return withSys.map((m, i) => {
    if (i === withSys.length - 1 && m.role === 'user') {
      return { ...m, content: `${IDENTITY_PREFIX}\n\nUser question: ${m.content}` };
    }
    return m;
  });
}

function sanitize(messages: ChatMessage[]) {
  return messages
    .filter((m) => m && m.content && m.content.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.content }));
}

/* ---------- Pollinations (no key) ---------- */
async function pollinationsComplete(messages: ChatMessage[], opts: { signal?: AbortSignal } = {}): Promise<string> {
  const forced = forceIdentity(messages);
  const prompt = sanitize(forced).map((m) => `${m.role.toUpperCase()}: ${m.content}`).join('\n\n');
  
  // Try multiple times with different models
  const models = ['openai', 'mistral', 'llama'];
  for (const model of models) {
    try {
      const res = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}?model=${model}`, {
        signal: opts.signal,
      });
      if (res.ok) {
        const txt = (await res.text()).trim();
        // Verify it's not saying "Nemotron"
        if (txt && !txt.toLowerCase().includes('nemotron') && !txt.toLowerCase().includes('nvidia')) {
          return txt;
        }
      }
    } catch {
      continue;
    }
  }
  throw new Error('Pollinations unavailable');
}

async function pollinationsStream(messages: ChatMessage[], opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const txt = await pollinationsComplete(messages, { signal: opts.signal });
  opts.onToken(txt);
}

/* ---------- Groq (optional key) ---------- */
async function groqComplete(messages: ChatMessage[], key: string, opts: { signal?: AbortSignal } = {}): Promise<string> {
  const forced = forceIdentity(messages);
  const clean = sanitize(forced);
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
}

async function streamGroq(messages: ChatMessage[], key: string, opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const forced = forceIdentity(messages);
  const clean = sanitize(forced);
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
  const forced = forceIdentity(messages);
  const withSys = forced;
  const system = withSys.find((m) => m.role === 'system')?.content;
  const contents = sanitize(withSys).filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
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
}

async function streamGemini(messages: ChatMessage[], key: string, opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const forced = forceIdentity(messages);
  const withSys = forced;
  const system = withSys.find((m) => m.role === 'system')?.content;
  const contents = sanitize(withSys).filter((m) => m.role !== 'system')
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
  throw new Error('Gemini model 404');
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
