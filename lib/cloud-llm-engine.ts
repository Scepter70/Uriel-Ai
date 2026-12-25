/**
 * cloud-llm-engine.ts
 * Uses FREE, no-card providers only: Groq (primary) and Google Gemini (backup).
 * OpenRouter has been removed entirely.
 */
import type { ChatMessage } from './types';

const GEMINI_MODEL = 'gemini-1.5-flash';
const GROQ_MODELS = ['llama-3.1-8b-instant', 'llama-3.3-70b-versatile'];

// Concise persona so simple questions ("what is your name?") get short answers.
const SYSTEM_PERSONA: ChatMessage = {
  id: 'persona',
  role: 'system',
  content:
    'You are Uriel-AI, a helpful assistant created by Chetachukwu Sixtus Obiorah. ' +
    'For greetings and simple identity questions (e.g. "what is your name?", "who are you?"), ' +
    'reply in ONE or TWO short sentences only. Do not write code or long explanations unless asked.',
  createdAt: Date.now(),
};

function getKeys() {
  if (typeof window === 'undefined') return { groq: '', gemini: '' };
  return {
    groq: localStorage.getItem('uriel-groq-key') || '',
    gemini: localStorage.getItem('uriel-gemini-key') || '',
  };
}

export async function streamCloudChat(
  history: ChatMessage[],
  opts: { onToken: (t: string) => void; signal: AbortSignal }
): Promise<void> {
  const { groq, gemini } = getKeys();
  const messages =
    history[0]?.role === 'system' ? history : [SYSTEM_PERSONA, ...history];

  if (groq) {
    try {
      await streamGroq(messages, groq, opts);
      return;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!msg.includes('404')) throw e; // only fall through on model-not-found
    }
  }
  if (gemini) {
    await streamGemini(messages, gemini, opts);
    return;
  }
  throw new Error(
    'No cloud key found. Open ⚙️ Settings, paste a free Groq or Gemini key, then Save Keys.'
  );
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
    if (res.status === 404) continue; // try next model id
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
