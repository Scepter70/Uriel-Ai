'use client';

import { useEffect, useRef } from 'react';
import {
  BrainCircuit,
  CheckCircle2,
  CircleDashed,
  FileSearch,
  Loader2,
  Terminal,
  XCircle,
} from 'lucide-react';
import type { AgentEvent, AgentRole } from '@/lib/types';

interface Props {
  events: AgentEvent[];
  active: boolean;
}

const ROLE_META: Record<AgentRole, { color: string; icon: React.ReactNode }> = {
  Planner: { color: 'var(--accent-indigo)', icon: <BrainCircuit className="h-4 w-4" /> },
  Researcher: { color: 'var(--accent-cyan)', icon: <FileSearch className="h-4 w-4" /> },
  Coder: { color: 'var(--accent-emerald)', icon: <Terminal className="h-4 w-4" /> },
  Reviewer: { color: 'var(--accent-amber)', icon: <CheckCircle2 className="h-4 w-4" /> },
};

function StatusIcon({ status }: { status: AgentEvent['status'] }) {
  switch (status) {
    case 'running':
      return <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-cyan)]" />;
    case 'completed':
      return <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />;
    case 'failed':
      return <XCircle className="h-3.5 w-3.5 text-[var(--accent-rose)]" />;
    default:
      return <CircleDashed className="h-3.5 w-3.5 text-[var(--text-muted)]" />;
  }
}

/**
 * AgentWorkspace — a live telemetry panel visualizing the cognitive trace of
 * the multi-agent system: planning, tool invocations, and inter-agent handoffs.
 */
export default function AgentWorkspace({ events, active }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [events]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="flex items-center gap-2">
          <BrainCircuit className="h-4 w-4 text-[var(--accent-violet)]" />
          <h3 className="text-sm font-semibold">Agent Workspace</h3>
        </div>
        {active && (
          <span className="flex items-center gap-1.5 rounded-full bg-[var(--accent-emerald)]/15 px-2.5 py-1 text-xs font-medium text-[var(--accent-emerald)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-emerald)] animate-pulse-dot" />
            Orchestrating
          </span>
        )}
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4">
        {events.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-[var(--text-muted)]">
            <BrainCircuit className="h-10 w-10 opacity-30" />
            <p className="max-w-[240px] text-xs">
              Enable <span className="text-[var(--accent-amber)]">Agents</span> and send a prompt to watch
              the Planner, Researcher, Coder, and Reviewer collaborate in real time.
            </p>
          </div>
        ) : (
          <ol className="relative space-y-3 border-l border-[var(--border-subtle)] pl-4">
            {events.map((e) => {
              const meta = ROLE_META[e.agent];
              return (
                <li key={e.id} className="animate-fade-in-up">
                  <span
                    className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-[var(--bg-secondary)]"
                    style={{ background: meta.color }}
                  />
                  <div className="panel p-3">
                    <div className="mb-1.5 flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: meta.color }}>
                        {meta.icon}
                        {e.agent}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
                          {e.type}
                        </span>
                        <StatusIcon status={e.status} />
                      </div>
                    </div>

                    {e.toolName && (
                      <div className="mb-1.5 inline-flex items-center gap-1 rounded bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] text-[var(--accent-cyan)]">
                        <Terminal className="h-3 w-3" /> {e.toolName}
                      </div>
                    )}

                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">
                      {e.content}
                    </p>

                    {e.toolInput && (
                      <pre className="mt-2 overflow-x-auto rounded bg-[#0d1117] p-2 font-mono text-[10px] text-[var(--text-muted)]">
                        {e.toolInput}
                      </pre>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
