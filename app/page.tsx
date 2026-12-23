'use client';

import { useCallback, useRef, useState } from 'react';
import { Cpu, Cloud, Settings, Sparkles, Bot } from 'lucide-react';
import ChatInterface from '@/components/ChatInterface';
import AgentWorkspace from '@/components/AgentWorkspace';
import FileUpload from '@/components/FileUpload';
import SettingsPanel from '@/components/SettingsPanel';
import { streamLocalChat } from '@/lib/web-llm-engine';
import { streamCloudChat } from '@/lib/cloud-llm-engine';
import { runAgentWorkflow } from '@/lib/agent-graph';
import { retrieveContext } from '@/lib/local-rag';
import type {
  AgentEvent,
  ChatMessage,
  EngineMode,
  MemoryDocument,
} from '@/lib/types';

/**
 * Home — the primary orchestration surface of the platform.
 *
 * This client component owns the single source of truth for conversation
 * state, engine selection, agent telemetry, and RAG memory. It routes each
 * user turn through either the local WebGPU engine or the cloud engine,
 * optionally invoking the LangGraph multi-agent workflow.
 */
export default function Home() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mode, setMode] = useState<EngineMode>('browser');
  const [useAgentOrchestration, setUseAgentOrchestration] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [agentEvents, setAgentEvents] = useState<AgentEvent[]>([]);
  const [memoryDocs, setMemoryDocs] = useState<MemoryDocument[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const appendAgentEvent = useCallback((event: AgentEvent) => {
    setAgentEvents((prev) => {
      const existing = prev.findIndex((e) => e.id === event.id);
      if (existing === -1) return [...prev, event];
      const next = [...prev];
      next[existing] = event;
      return next;
    });
  }, []);

  const handleSend = useCallback(
    async (rawPrompt: string) => {
      if (isStreaming) return;
      const prompt = rawPrompt.trim();
      if (!prompt) return;

      const userMsg: ChatMessage = {
        id: crypto.randomUUID(),
        role: 'user',
        content: prompt,
        createdAt: Date.now(),
        engine: mode,
      };
      const assistantId = crypto.randomUUID();
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        createdAt: Date.now(),
        engine: mode,
      };

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setIsStreaming(true);
      setAgentEvents([]);

      const controller = new AbortController();
      abortRef.current = controller;

      const updateAssistant = (token: string) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, content: m.content + token } : m
          )
        );
      };

      try {
        // Inject client-side RAG context retrieved from uploaded documents.
        const context = await retrieveContext(prompt);
        const history: ChatMessage[] = [
          ...(context
            ? [
                {
                  id: 'rag-system',
                  role: 'system' as const,
                  content: `Retrieved local document context:\n${context}`,
                  createdAt: Date.now(),
                },
              ]
            : []),
          ...messages,
          userMsg,
        ];

        if (useAgentOrchestration) {
          await runAgentWorkflow({
            prompt,
            history,
            mode,
            signal: controller.signal,
            onToken: updateAssistant,
            onAgentEvent: appendAgentEvent,
          });
        } else if (mode === 'browser') {
          await streamLocalChat(history, { onToken: updateAssistant, signal: controller.signal });
        } else {
          await streamCloudChat(history, { onToken: updateAssistant, signal: controller.signal });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: `⚠️ ${msg}`, isError: true }
              : m
          )
        );
      } finally {
        setIsStreaming(false);
        abortRef.current = null;
      }
    },
    [isStreaming, mode, useAgentOrchestration, messages, appendAgentEvent]
  );

  const handleAbort = useCallback(() => {
    abortRef.current?.abort();
    setIsStreaming(false);
  }, []);

  const handleClear = useCallback(() => {
    setMessages([]);
    setAgentEvents([]);
  }, []);

  return (
    <main className="flex h-screen flex-col overflow-hidden">
      {/* ---- Top Navigation ---- */}
      <header className="glass z-20 flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--accent-indigo)] to-[var(--accent-violet)]">
            <Sparkles className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="text-base font-semibold leading-tight">Uriel-AI</h1>
            <p className="text-xs text-[var(--text-muted)]">
              Generative AI &amp; Multi-Agent Platform
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Engine toggle */}
          <div className="flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-1">
            <button
              onClick={() => setMode('browser')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${
                mode === 'browser'
                  ? 'bg-[var(--accent-emerald)] text-black'
                  : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" /> Browser (WebGPU)
            </button>
            <button
              onClick={() => setMode('cloud')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${
                mode === 'cloud'
                  ? 'bg-[var(--accent-indigo)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-white'
              }`}
            >
              <Cloud className="h-3.5 w-3.5" /> Cloud
            </button>
          </div>

          {/* Agent orchestration toggle */}
          <button
            onClick={() => setUseAgentOrchestration((v) => !v)}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all ${
              useAgentOrchestration
                ? 'border-[var(--accent-amber)] bg-[var(--accent-amber)]/15 text-[var(--accent-amber)]'
                : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white'
            }`}
          >
            <Bot className="h-3.5 w-3.5" /> Agents {useAgentOrchestration ? 'ON' : 'OFF'}
          </button>

          <button
            onClick={() => setShowSettings(true)}
            className="btn-ghost"
            aria-label="Open settings"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* ---- Workspace Grid ---- */}
      <div className="flex flex-1 overflow-hidden">
        <section className="flex min-w-0 flex-1 flex-col">
          <ChatInterface
            messages={messages}
            isStreaming={isStreaming}
            mode={mode}
            onSend={handleSend}
            onAbort={handleAbort}
            onClear={handleClear}
          />
          <FileUpload
            memoryDocs={memoryDocs}
            onMemoryChange={setMemoryDocs}
          />
        </section>

        <aside className="hidden w-[380px] shrink-0 border-l border-[var(--border-subtle)] lg:block">
          <AgentWorkspace events={agentEvents} active={isStreaming && useAgentOrchestration} />
        </aside>
      </div>

      {showSettings && (
        <SettingsPanel mode={mode} onClose={() => setShowSettings(false)} />
      )}
    </main>
  );
}
