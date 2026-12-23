/**
 * cloud-llm-engine.ts
 * ----------------------------------------------------------------------------
 * Heavy Cloud Mode with a DUAL-DEPLOYMENT runtime:
 *
 *   • Server Mode (Vercel / Render / local `npm run dev`):
 *       The client POSTs to /api/chat, a secure Next.js Route Handler proxies
 *       to OpenRouter/Groq. API keys never reach the browser.
 *
 *   • Pages Mode (static GitHub Pages build):
 *       No backend exists, so the client streams DIRECTLY from OpenRouter/Groq
 *       using Bring-Your-Own-Key credentials persisted in localStorage.
 * ----------------------------------------------------------------------------
 */
import type { ChatMessage, StoredApiKeys } from './types';

const KEYS_STORAGE = 'uriel-api-keys';
const MODEL_STORAGE = 'uriel-cloud-model';

export const CLOUD_PROVIDERS = {
  openrouter: {
    label: 'OpenRouter',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModel: 'meta-llama/llama-3.1-8b-instruct',
    keyPrefix: 'sk-or-',
  },
  groq: {
    label: 'Groq',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    defaultModel: 'llama-3.1-8b-instant',
    keyPrefix: 'gsk_',
  },
} as const;

export type CloudProvider = keyof typeof CLOUD_PROVIDERS;

/**
 * True when the deployment can execute /api/* route handlers.
 * The Pages CI workflow sets NEXT_PUBLIC_DEPLOY_MODE=pages at build time;
 * every other environment (Vercel, Render, local dev) defaults to server mode.
 */
export function isServerMode(): boolean {
  if (typeof window === 'undefined') return true;
  return process.env.NEXT_PUBLIC_DEPLOY_MODE !== 'pages';
}

/* ------------------------------ Key storage ------------------------------ */

export function getStoredKeys(): StoredApiKeys {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(window.localStorage.getItem(KEYS_STORAGE) ?? '{}');
  } catch {
    return {};
  }
}

export function setStoredKeys(keys: StoredApiKeys): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(KEYS_STORAGE, JSON.stringify(keys));
}

export function getCloudModel(): string {
  if (typeof window === 'undefined') return CLOUD_PROVIDERS.openrouter.defaultModel;
  return window.localStorage.getItem(MODEL_STORAGE) || CLOUD_PROVIDERS.openrouter.defaultModel;
}

export function setCloudModel(model: string): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(MODEL_STORAGE, model);
}

/* --------------------------- Provider resolution -------------------------- */

function resolveProvider(keys: StoredApiKeys): CloudProvider | null {
  if (keys.openrouter?.trim()) return 'openrouter';
  if (keys.groq?.trim()) return 'groq';
  return null;
}

function toApiMessages(history: ChatMessage[]) {
  return history
    .filter((m) => m.content.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.content }));
}

/** Parses an OpenAI-compatible SSE stream, invoking onToken per delta. */
async function consumeSSE(
  response: Response,
  onToken: (token: string) => void,
  signal: AbortSignal
): Promise<void> {
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Cloud provider error ${response.status}: ${body.slice(0, 300)}`);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Streaming is not supported by this browser.');

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    if (signal.aborted) {
      await reader.cancel();
      return;
    }
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === '[DONE]') return;
      try {
        const json = JSON.parse(payload);
        const delta: string | undefined = json.choices?.[0]?.delta?.content;
        if (delta) onToken(delta);
      } catch {
        /* ignore malformed keep-alive fragments */
      }
    }
  }
}

/**
 * Primary entry point used by app/page.tsx.
 * Automatically selects the secure server proxy or BYOK direct streaming.
 */
export async function streamCloudChat(
  history: ChatMessage[],
  opts: { onToken: (token: string) => void; signal: AbortSignal }
): Promise<void> {
  const messages = toApiMessages(history);

  /* ---- Path A: Server Mode — proxy through the secure /api/chat route ---- */
  if (isServerMode()) {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages }),
      signal: opts.signal,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Server route failed (${res.status}): ${detail.slice(0, 300)}`);
    }
    const reader = res.body?.getReader();
    if (!reader) throw new Error('Streaming is not supported by this browser.');
    const decoder = new TextDecoder();
    while (true) {
      if (opts.signal.aborted) {
        await reader.cancel();
        return;
      }
      const { done, value } = await reader.read();
      if (done) break;
      opts.onToken(decoder.decode(value, { stream: true }));
    }
    return;
  }

  /* ---- Path B: Pages Mode — BYOK direct streaming ------------------------ */
  const keys = getStoredKeys();
  const provider = resolveProvider(keys);
  if (!provider) {
    throw new Error(
      'No cloud API key configured. Open Settings and add an OpenRouter or Groq key (BYOK mode).'
    );
  }

  const cfg = CLOUD_PROVIDERS[provider];
  const apiKey = provider === 'openrouter' ? keys.openrouter : keys.groq;

  const res = await fetch(cfg.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...(provider === 'openrouter'
        ? { 'HTTP-Referer': window.location.origin, 'X-Title': 'Uriel-AI Platform' }
        : {}),
    },
    body: JSON.stringify({
      model: getCloudModel(),
      messages,
      stream: true,
      temperature: 0.7,
      max_tokens: 2048,
    }),
    signal: opts.signal,
  });

  await consumeSSE(res, opts.onToken, opts.signal);
}

/**
 * Non-streaming JSON completion used by the agent graph for tool-style calls.
 */
export async function cloudComplete(
  messages: ChatMessage[],
  signal: AbortSignal
): Promise<string> {
  const keys = getStoredKeys();
  const provider = resolveProvider(keys);

  if (isServerMode()) {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages, complete: true }),
      signal,
    });
    if (!res.ok) throw new Error(`Server route failed (${res.status})`);
    return res.text();
  }

  if (!provider) throw new Error('No cloud API key configured (BYOK mode).');
  const cfg = CLOUD_PROVIDERS[provider];
  const apiKey = provider === 'openrouter' ? keys.openrouter : keys.groq;

  const res = await fetch(cfg.endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...(provider === 'openrouter'
        ? { 'HTTP-Referer': window.location.origin, 'X-Title': 'Uriel-AI Platform' }
        : {}),
    },
    body: JSON.stringify({
      model: getCloudModel(),
      messages: toApiMessages(messages),
      stream: false,
      temperature: 0.4,
    }),
    signal,
  });
  if (!res.ok) throw new Error(`Cloud provider error ${res.status}`);
  const json = await res.json();
  return json.choices?.[0]?.message?.content ?? '';
}
