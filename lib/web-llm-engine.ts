import { CreateMLCEngine, type MLCEngineInterface } from '@mlc-ai/web-llm';
import type { ChatMessage } from './types';

export const DEFAULT_LOCAL_MODEL = 'Llama-3.2-1B-Instruct-q4f16_1-MLC';

export const LOCAL_MODELS = [
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 1B (fast, ~1 GB)' },
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen 2.5 1.5B (balanced)' },
  { id: 'Phi-3.5-mini-instruct-q4f16_1-MLC', label: 'Phi-3.5 Mini (strong reasoning, ~2.5 GB)' },
] as const;

let enginePromise: Promise<MLCEngineInterface> | null = null;
let currentModel = DEFAULT_LOCAL_MODEL;
let isInitializing = false;

export function isWebGPUSupported(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

export type InitProgressHandler = (progress: {
  progress: number;
  text: string;
}) => void;

export async function getEngine(
  modelId: string = currentModel,
  onProgress?: InitProgressHandler
): Promise<MLCEngineInterface> {
  if (!isWebGPUSupported()) {
    throw new Error(
      'WebGPU is not available in this browser. Use Chrome 113+, Edge 113+, or enable WebGPU in flags.'
    );
  }

  // Return existing engine if same model
  if (enginePromise && modelId === currentModel && !isInitializing) {
    try {
      const engine = await enginePromise;
      // Check if engine is still valid
      if (engine) return engine;
    } catch {
      // Engine failed, recreate
      enginePromise = null;
    }
  }

  isInitializing = true;
  currentModel = modelId;
  
  enginePromise = CreateMLCEngine(modelId, {
    initProgressCallback: onProgress,
  })
    .then((engine) => {
      isInitializing = false;
      return engine;
    })
    .catch((err) => {
      isInitializing = false;
      enginePromise = null;
      throw err;
    });

  return enginePromise;
}

function toWebLLMMessages(history: ChatMessage[]) {
  return history
    .filter((m) => m.content.trim().length > 0)
    .map((m) => ({ role: m.role, content: m.content }));
}

export async function streamLocalChat(
  history: ChatMessage[],
  opts: {
    onToken: (token: string) => void;
    signal: AbortSignal;
    modelId?: string;
    onInitProgress?: InitProgressHandler;
  }
): Promise<void> {
  let engine: MLCEngineInterface;
  try {
    engine = await getEngine(opts.modelId ?? currentModel, opts.onInitProgress);
  } catch (err) {
    throw new Error(`Failed to initialize model: ${err instanceof Error ? err.message : 'Unknown error'}. Try refreshing the page.`);
  }

  try {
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
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown error';
    if (msg.includes('disposed') || msg.includes('no longer exists')) {
      throw new Error('GPU context was lost. Please refresh the page and try again.');
    }
    throw err;
  }
}
