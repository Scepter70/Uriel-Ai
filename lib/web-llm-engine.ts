/**
 * web-llm-engine.ts
 * ----------------------------------------------------------------------------
 * Browser Mode: executes open-source LLMs entirely on-device via WebGPU using
 * @mlc-ai/web-llm. No network requests, no API keys, no data leaves the device.
 * Ideal for privacy-sensitive research and offline demonstrations.
 * ----------------------------------------------------------------------------
 */
import { CreateMLCEngine, type MLCEngineInterface } from '@mlc-ai/web-llm';
import type { ChatMessage } from './types';

/** Lightweight, WebGPU-friendly default model (~1 GB VRAM). */
export const DEFAULT_LOCAL_MODEL = 'Llama-3.2-1B-Instruct-q4f16_1-MLC';

/** Curated model catalog exposed to the UI. */
export const LOCAL_MODELS = [
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 1B (fast, ~1 GB)' },
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen 2.5 1.5B (balanced)' },
  { id: 'Phi-3.5-mini-instruct-q4f16_1-MLC', label: 'Phi-3.5 Mini (strong reasoning, ~2.5 GB)' },
] as const;

let enginePromise: Promise<MLCEngineInterface> | null = null;
let currentModel = DEFAULT_LOCAL_MODEL;

/** Detects WebGPU availability before attempting model download. */
export function isWebGPUSupported(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

export type InitProgressHandler = (progress: {
  progress: number;
  text: string;
}) => void;

/**
 * Lazily creates (or reuses) the singleton WebLLM engine.
 * Downloads are cached by the browser (Cache API), so subsequent loads are instant.
 */
export async function getEngine(
  modelId: string = currentModel,
  onProgress?: InitProgressHandler
): Promise<MLCEngineInterface> {
  if (!isWebGPUSupported()) {
    throw new Error(
      'WebGPU is not available in this browser. Use Chrome 113+, Edge 113+, or enable WebGPU in flags.'
    );
  }

  if (enginePromise && modelId === currentModel) {
    return enginePromise;
  }

  currentModel = modelId;
  enginePromise = CreateMLCEngine(modelId, {
    initProgressCallback: onProgress,
  }).catch((err) => {
    enginePromise = null; // allow retry after failure
    throw err;
  });

  return enginePromise;
}

function toWebLLMMessages(history: ChatMessage[]) {
  return history
    .filter((m) => m.content.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.content }));
}

/**
 * Streams a local chat completion token-by-token.
 * Respects the AbortSignal so the UI "Stop" button halts generation instantly.
 */
export async function streamLocalChat(
  history: ChatMessage[],
  opts: {
    onToken: (token: string) => void;
    signal: AbortSignal;
    modelId?: string;
    onInitProgress?: InitProgressHandler;
  }
): Promise<void> {
  const engine = await getEngine(opts.modelId ?? currentModel, opts.onInitProgress);

  const stream = await engine.chat.completions.create({
    messages: toWebLLMMessages(history),
    stream: true,
    temperature: 0.7,
    max_tokens: 2048,
  });

  for await (const chunk of stream) {
    if (opts.signal.aborted) {
      await engine.interruptGenerate();
      break;
    }
    const delta = chunk.choices?.[0]?.delta?.content;
    if (delta) opts.onToken(delta);
  }
}

/** Clears the cached engine (e.g., when switching models). */
export async function resetEngine(): Promise<void> {
  if (enginePromise) {
    const engine = await enginePromise;
    await engine.reset();
    enginePromise = null;
  }
}
