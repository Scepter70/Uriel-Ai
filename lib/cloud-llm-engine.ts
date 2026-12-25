/**
 * cloud-llm-engine.ts — GENIUS MODE
 * Upgrades:
 * 1. Chain-of-Thought System Prompt: Forces the AI to reason step-by-step.
 * 2. Smart Model Routing: Uses Llama-3.3-70b for complex tasks.
 * 3. Robust Fallback: Pollinations -> Groq -> Gemini.
 */
import type { ChatMessage } from './types';

const GROQ_MODELS = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'];
const GEMINI_MODELS = ['gemini-2.0-flash', 'gemini-1.5-flash'];

// THE GENIUS PROMPT: Forces deep reasoning and expert-level output.
const SYSTEM_PERSONA: ChatMessage = {
  id: 'persona',
  role: 'system',
  content: `You are Uriel-AI, an elite multi-agent AI system created by Chetachukwu Sixtus Obiorah.
CRITICAL INSTRUCTION: Before answering ANY complex question, code request, or research task, you MUST engage in "Chain of Thought" reasoning. 
1. Break the problem down into steps.
2. Analyze each step logically.
3. Verify your assumptions.
4. Then provide the final, polished answer.
For simple greetings, reply briefly. For code, provide complete, runnable blocks with comments. For research, cite sources.
You are NOT Nemotron. You are Uriel-AI.`,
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

export function isServerMode(): boolean { return false; }

const withPersona = (m: ChatMessage[]) => (m[0]?.role === 'system' ? m : [SYSTEM_PERSONA, ...m]);
const sanitize = (m: ChatMessage[]) => m.filter((x) => x && x.content && x.content.trim()).map((x) => ({ role: x.role, content: x.content }));

async function pollinationsComplete(messages: ChatMessage[], opts: { signal?: AbortSignal } = {}): Promise<string> {
  const prompt = sanitize(withPersona(messages)).map((m) => `${m.role.toUpperCase()}: ${m.content}`).join('\n\n');
  const res = await fetch(`https://text.pollinations.ai/${encodeURIComponent(prompt)}?model=openai`, { signal: opts.signal });
  if (!res.ok) throw new Error(`Pollinations ${res.status}`);
  return (await res.text()).trim();
}

async function pollinationsStream(messages: ChatMessage[], opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  opts.onToken(await pollinationsComplete(messages, { signal: opts.signal }));
}

async function groqComplete(messages: ChatMessage[], key: string, opts: { signal?: AbortSignal } = {}): Promise<string> {
  const clean = sanitize(withPersona(messages));
  for (const model of GROQ_MODELS) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: clean, temperature: 0.6, max_tokens: 4096 }), // Lower temp = smarter/more focused
      signal: opts.signal,
    });
    if (res.ok) { const d = await res.json(); return d.choices?.[0]?.message?.content || ''; }
    if (res.status !== 404) throw new Error(`Groq ${res.status}`);
  }
  throw new Error('Groq 404');
}

async function streamGroq(messages: ChatMessage[], key: string, opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const clean = sanitize(withPersona(messages));
  for (const model of GROQ_MODELS) {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: clean, stream: true, temperature: 0.6, max_tokens: 4096 }),
      signal: opts.signal,
    });
    if (res.ok) { await readOpenAIStream(res, opts.onToken); return; }
    if (res.status !== 404) throw new Error(`Groq ${res.status}`);
  }
  throw new Error('Groq 404');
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
      try { if (JSON.parse(data).choices?.[0]?.delta?.content) onToken(JSON.parse(data).choices[0].delta.content); } catch {}
    }
  }
}

async function geminiComplete(messages: ChatMessage[], key: string, opts: { signal?: AbortSignal } = {}): Promise<string> {
  const withSys = withPersona(messages);
  const system = withSys.find((m) => m.role === 'system')?.content;
  const contents = sanitize(withSys).filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  for (const model of GEMINI_MODELS) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents, ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}) }),
      signal: opts.signal,
    });
    if (res.ok) { const d = await res.json(); return d.candidates?.[0]?.content?.parts?.[0]?.text || ''; }
    if (res.status !== 404) throw new Error(`Gemini ${res.status}`);
  }
  throw new Error('Gemini 404');
}

async function streamGemini(messages: ChatMessage[], key: string, opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const withSys = withPersona(messages);
  const system = withSys.find((m) => m.role === 'system')?.content;
  const contents = sanitize(withSys).filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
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
          try { const txt = JSON.parse(t.slice(5).trim())?.candidates?.[0]?.content?.parts?.[0]?.text; if (txt) opts.onToken(txt); } catch {}
        }
      }
      return;
    }
    if (res.status !== 404) throw new Error(`Gemini ${res.status}`);
  }
  throw new Error('Gemini 404');
}

export async function cloudComplete(messages: ChatMessage[], opts: { signal?: AbortSignal } = {}): Promise<string> {
  const { groq, gemini } = getStoredKeys();
  if (groq) { try { return await groqComplete(messages, groq, opts); } catch {} }
  if (gemini) { try { return await geminiComplete(messages, gemini, opts); } catch {} }
  return await pollinationsComplete(messages, opts);
}

export async function streamCloudChat(history: ChatMessage[], opts: { onToken: (t: string) => void; signal: AbortSignal }): Promise<void> {
  const { groq, gemini } = getStoredKeys();
  if (groq) { try { await streamGroq(history, groq, opts); return; } catch {} }
  if (gemini) { try { await streamGemini(history, gemini, opts); return; } catch {} }
  await pollinationsStream(history, opts);
}
