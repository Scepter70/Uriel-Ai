'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Download, Loader2, Square, Trash2, User, Sparkles } from 'lucide-react';
import MarkdownRenderer from './MarkdownRenderer';
import type { ChatMessage, EngineMode } from '@/lib/types';

interface Props {
  messages: ChatMessage[];
  isStreaming: boolean;
  mode: EngineMode;
  status?: string;
  onSend: (prompt: string) => void;
  onAbort: () => void;
  onClear: () => void;
}

const SUGGESTIONS = [
  'Explain how WebGPU enables in-browser LLM inference',
  'Build a Python script to scrape and summarize news',
  'Review this React component for performance issues',
  'Design a multi-agent RAG pipeline architecture',
];

export default function ChatInterface({
  messages,
  isStreaming,
  mode,
  status,
  onSend,
  onAbort,
  onClear,
}: Props) {
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages, status]);

  const submit = () => {
    if (!input.trim() || isStreaming) return;
    onSend(input);
    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const autoResize = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* ---- Message Stream ---- */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6">
        {messages.length === 0 ? (
          <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center gap-6 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[var(--accent-indigo)] to-[var(--accent-violet)] shadow-lg shadow-indigo-500/20">
              <Sparkles className="h-8 w-8 text-white" />
            </div>
            <div>
              <h2 className="text-2xl font-semibold">Welcome to Uriel-AI</h2>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">
                Run open-source LLMs directly in your browser via WebGPU, or
                connect heavyweight cloud models. Toggle{' '}
                <span className="text-[var(--accent-amber)]">Agents</span> to
                orchestrate a Researcher → Coder → Reviewer workflow.
              </p>
              <p className="mt-3 text-xs text-[var(--text-muted)]">
                Created by{' '}
                <span className="font-medium text-[var(--text-secondary)]">
                  Chetachukwu Sixtus Obiorah
                </span>
              </p>
            </div>
            <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => {
                    setInput(s);
                    textareaRef.current?.focus();
                  }}
                  className="panel px-4 py-3 text-left text-sm text-[var(--text-secondary)] transition-all hover:border-[var(--border-active)] hover:text-white"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-6">
            {messages.map((m) => (
              <div key={m.id} className="flex gap-3 animate-fade-in-up">
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                    m.role === 'user'
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                      : 'bg-gradient-to-br from-[var(--accent-indigo)] to-[var(--accent-violet)] text-white'
                  }`}
                >
                  {m.role === 'user' ? (
                    <User className="h-4 w-4" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <span className="font-medium text-[var(--text-secondary)]">
                      {m.role === 'user'
                        ? 'You'
                        : `Uriel-AI (${m.engine === 'cloud' ? '☁️ Cloud' : '💻 Local'})`}
                    </span>
                  </div>
                  {m.role === 'assistant' ? (
                    m.content ? (
                      <MarkdownRenderer content={m.content} />
                    ) : isStreaming ? (
                      status ? (
                        <span className="inline-flex items-center gap-2 text-sm text-[var(--accent-cyan)]">
                          <Download className="h-4 w-4 animate-pulse" />
                          {status}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-2 text-sm text-[var(--text-muted)]">
                          <Loader2 className="h-4 w-4 animate-spin" />{' '}
                          Thinking…
                        </span>
                      )
                    ) : null
                  ) : (
                    <p className="whitespace-pre-wrap text-[15px]">
                      {m.content}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ---- Composer ---- */}
      <div className="border-t border-[var(--border-subtle)] px-4 py-3">
        <div className="mx-auto max-w-3xl">
          <div className="panel flex items-end gap-2 p-2">
            <textarea
              ref={textareaRef}
              value={input}
              onChange={autoResize}
              onKeyDown={onKeyDown}
              rows={1}
              placeholder={`Message Uriel-AI (${
                mode === 'cloud' ? 'Cloud' : 'Local WebGPU'
              })…`}
              className="max-h-44 flex-1 resize-none bg-transparent px-2 py-2 text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            {isStreaming ? (
              <button
                onClick={onAbort}
                className="btn-primary !bg-[var(--accent-rose)]"
                aria-label="Stop"
              >
                <Square className="h-4 w-4" />
              </button>
            ) : (
              <button
                onClick={submit}
                disabled={!input.trim()}
                className="btn-primary"
                aria-label="Send"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="mt-2 flex items-center justify-between px-1 text-xs text-[var(--text-muted)]">
            <span>Enter to send · Shift+Enter for newline</span>
            {messages.length > 0 && (
              <button onClick={onClear} className="btn-ghost !py-1 text-xs">
                <Trash2 className="h-3.5 w-3.5" /> Clear this chat
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
