'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Cloud, Cpu, LogIn, LogOut, Menu, Settings, Sparkles } from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import ChatInterface from '@/components/ChatInterface';
import AgentWorkspace from '@/components/AgentWorkspace';
import FileUpload from '@/components/FileUpload';
import SettingsPanel from '@/components/SettingsPanel';
import ChatSidebar from '@/components/ChatSidebar';
import AuthModal from '@/components/AuthModal';
import { streamLocalChat, isWebGPUSupported } from '@/lib/web-llm-engine';
import { streamCloudChat } from '@/lib/cloud-llm-engine';
import { runAgentWorkflow } from '@/lib/agent-graph';
import { retrieveContext } from '@/lib/local-rag';
import { createConversation, loadConversations, saveConversations } from '@/lib/chat-store';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';
import { fetchCloudConversations, upsertConversation, deleteConversation } from '@/lib/chat-sync';
import type {
  AgentEvent,
  ChatMessage,
  Conversation,
  EngineMode,
  MemoryDocument,
} from '@/lib/types';

const DRAFT_KEY = 'uriel-draft-v1';

/** Merge two conversation lists by id, keeping the newer copy of each. */
function mergeConversations(local: Conversation[], cloud: Conversation[]): Conversation[] {
  const map = new Map<string, Conversation>();
  for (const c of local) map.set(c.id, c);
  for (const c of cloud) {
    const existing = map.get(c.id);
    if (!existing || c.updatedAt >= existing.updatedAt) map.set(c.id, c);
  }
  return [...map.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

export default function Home() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [mode, setMode] = useState<EngineMode>('browser');
  const [useAgentOrchestration, setUseAgentOrchestration] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [localStatus, setLocalStatus] = useState('');
  const [agentEvents, setAgentEvents] = useState<AgentEvent[]>([]);
  const [memoryDocs, setMemoryDocs] = useState<MemoryDocument[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [showAuth, setShowAuth] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;
  const cloudMergedRef = useRef(false);

  const activeConversation = conversations.find((c) => c.id === activeId) ?? null;
  const messages = activeConversation?.messages ?? [];

  /* ---- 1. On mount: ALWAYS restore local chats first (never start empty) ---- */
  useEffect(() => {
    const local = loadConversations();
    if (local.length > 0) {
      setConversations(local);
      setActiveId(local[0].id);
    } else {
      const first = createConversation();
      setConversations([first]);
      setActiveId(first.id);
    }
  }, []);

  /* ---- 2. Auth listener: merge cloud into local, never wipe ---- */
  useEffect(() => {
    if (!isSupabaseConfigured) return;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);

      if (session?.user && !cloudMergedRef.current) {
        cloudMergedRef.current = true;
        fetchCloudConversations(session.user.id).then((cloudConvs) => {
          if (cloudConvs.length > 0) {
            setConversations((prev) => {
              const merged = mergeConversations(prev, cloudConvs);
              saveConversations(merged);
              return merged;
            });
          }
        });
      } else if (!session?.user) {
        cloudMergedRef.current = false;
        // Keep whatever is on screen (local). Do NOT clear.
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  /* ---- 3. Clean the #access_token from the URL after Supabase reads it ---- */
  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash.includes('access_token')) {
      const t = setTimeout(() => {
        window.history.replaceState(null, '', window.location.pathname);
      }, 1500);
      return () => clearTimeout(t);
    }
  }, []);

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
      if (isStreaming || !activeConversation) return;
      const prompt = rawPrompt.trim();
      if (!prompt) return;

      const convId = activeConversation.id;
      const priorMessages = activeConversation.messages;

      const userMsg: ChatMessage = { id: crypto.randomUUID(), role: 'user', content: prompt, createdAt: Date.now(), engine: mode };
      const assistantId = crypto.randomUUID();
      const assistantMsg: ChatMessage = { id: assistantId, role: 'assistant', content: '', createdAt: Date.now(), engine: mode };

      setConversations((prev) => {
        const next = prev.map((c) =>
          c.id === convId
            ? { ...c, messages: [...c.messages, userMsg, assistantMsg], title: c.messages.length === 0 ? prompt.slice(0, 48) : c.title, updatedAt: Date.now(), mode, agentsEnabled: useAgentOrchestration }
            : c
        );
        saveConversations(next);
        if (user && isSupabaseConfigured) upsertConversation(next.find((c) => c.id === convId)!, user.id);
        return next;
      });

      // Clear the saved draft for this conversation now that it was sent.
      try { localStorage.removeItem(`${DRAFT_KEY}:${convId}`); } catch { /* ignore */ }

      setIsStreaming(true);
      setAgentEvents([]);
      setLocalStatus('');

      const controller = new AbortController();
      abortRef.current = controller;

      const updateAssistant = (token: string) => {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === convId
              ? { ...c, messages: c.messages.map((m) => (m.id === assistantId ? { ...m, content: m.content + token } : m)) }
              : c
          )
        );
      };

      try {
        const context = await retrieveContext(prompt);
        const history: ChatMessage[] = [
          ...(context ? [{ id: 'rag-system', role: 'system' as const, content: `Retrieved local document context:\n${context}`, createdAt: Date.now() }] : []),
          ...priorMessages, userMsg,
        ];

        if (useAgentOrchestration) {
          await runAgentWorkflow({ prompt, history, mode, signal: controller.signal, onToken: updateAssistant, onAgentEvent: appendAgentEvent });
        } else if (mode === 'browser') {
          if (!isWebGPUSupported()) throw new Error('WebGPU not available in this browser. Switch to Cloud mode (add an API key in Settings).');
          setLocalStatus('Preparing local model…');
          await streamLocalChat(history, { onToken: updateAssistant, signal: controller.signal, onInitProgress: (p) => setLocalStatus(p.text) });
        } else {
          await streamCloudChat(history, { onToken: updateAssistant, signal: controller.signal });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        setConversations((prev) =>
          prev.map((c) =>
            c.id === convId
              ? { ...c, messages: c.messages.map((m) => (m.id === assistantId ? { ...m, content: `⚠️ ${msg}`, isError: true } : m)) }
              : c
          )
        );
      } finally {
        setIsStreaming(false);
        setLocalStatus('');
        abortRef.current = null;
        setConversations((prev) => {
          const next = prev.map((c) => (c.id === convId ? { ...c, updatedAt: Date.now() } : c));
          saveConversations(next);
          if (user && isSupabaseConfigured) upsertConversation(next.find((c) => c.id === convId)!, user.id);
          return next;
        });
      }
    },
    [isStreaming, activeConversation, mode, useAgentOrchestration, appendAgentEvent, user]
  );

  const handleAbort = useCallback(() => { abortRef.current?.abort(); setIsStreaming(false); setLocalStatus(''); }, []);

  const handleClear = useCallback(() => {
    setConversations((prev) => {
      const next = prev.map((c) => (c.id === activeIdRef.current ? { ...c, messages: [], title: 'New chat' } : c));
      saveConversations(next);
      if (user && isSupabaseConfigured) { const t = next.find((c) => c.id === activeIdRef.current); if (t) upsertConversation(t, user.id); }
      return next;
    });
    setAgentEvents([]);
  }, [user]);

  const handleNewChat = useCallback(() => {
    abortRef.current?.abort();
    const fresh = createConversation();
    setConversations((prev) => { const next = [fresh, ...prev]; saveConversations(next); return next; });
    setActiveId(fresh.id);
    setAgentEvents([]);
    setSidebarOpen(false);
  }, []);

  const handleSelectChat = useCallback((id: string) => { abortRef.current?.abort(); setIsStreaming(false); setActiveId(id); setAgentEvents([]); setSidebarOpen(false); }, []);

  const handleDeleteChat = useCallback(async (id: string) => {
    abortRef.current?.abort();
    setIsStreaming(false);
    if (user && isSupabaseConfigured) await deleteConversation(id);
    setConversations((prev) => {
      const remaining = prev.filter((c) => c.id !== id);
      const finalList = remaining.length === 0 ? [createConversation()] : remaining;
      saveConversations(finalList);
      if (id === activeIdRef.current) setActiveId(finalList[0].id);
      return finalList;
    });
    setAgentEvents([]);
  }, [user]);

  const handleSignOut = async () => {
    if (!isSupabaseConfigured) return;
    await supabase.auth.signOut();
    setUser(null);
    cloudMergedRef.current = false;
  };

  return (
    <main className="flex h-screen flex-col overflow-hidden">
      <header className="glass z-20 flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="flex items-center gap-3">
          <button onClick={() => setSidebarOpen(true)} className="btn-ghost !p-2 lg:hidden"><Menu className="h-4 w-4" /></button>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-[var(--accent-indigo)] to-[var(--accent-violet)]"><Sparkles className="h-5 w-5 text-white" /></div>
          <div><h1 className="text-base font-semibold leading-tight">Uriel-AI</h1><p className="text-xs text-[var(--text-muted)]">Generative AI &amp; Multi-Agent Platform</p></div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-tertiary)] p-1">
            <button onClick={() => setMode('browser')} className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${mode === 'browser' ? 'bg-[var(--accent-emerald)] text-black' : 'text-[var(--text-secondary)] hover:text-white'}`}><Cpu className="h-3.5 w-3.5" /> Browser</button>
            <button onClick={() => setMode('cloud')} className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${mode === 'cloud' ? 'bg-[var(--accent-indigo)] text-white' : 'text-[var(--text-secondary)] hover:text-white'}`}><Cloud className="h-3.5 w-3.5" /> Cloud</button>
          </div>
          <button onClick={() => setUseAgentOrchestration((v) => !v)} className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-all ${useAgentOrchestration ? 'border-[var(--accent-amber)] bg-[var(--accent-amber)]/15 text-[var(--accent-amber)]' : 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-white'}`}><Bot className="h-3.5 w-3.5" /> Agents {useAgentOrchestration ? 'ON' : 'OFF'}</button>
          <button onClick={() => setShowSettings(true)} className="btn-ghost"><Settings className="h-4 w-4" /></button>
          {isSupabaseConfigured && (
            user ? (
              <button onClick={handleSignOut} className="btn-ghost" title={user.email ?? ''}><LogOut className="h-4 w-4" /></button>
            ) : (
              <button onClick={() => setShowAuth(true)} className="btn-primary !px-3"><LogIn className="h-4 w-4" /> Sign In</button>
            )
          )}
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        <ChatSidebar conversations={conversations} activeId={activeId} open={sidebarOpen} onClose={() => setSidebarOpen(false)} onSelect={handleSelectChat} onNew={handleNewChat} onDelete={handleDeleteChat} user={user} />
        <section className="flex min-w-0 flex-1 flex-col">
          <ChatInterface messages={messages} isStreaming={isStreaming} mode={mode} status={localStatus} onSend={handleSend} onAbort={handleAbort} onClear={handleClear} />
          <FileUpload memoryDocs={memoryDocs} onMemoryChange={setMemoryDocs} />
        </section>
        <aside className="hidden w-[380px] shrink-0 border-l border-[var(--border-subtle)] lg:block"><AgentWorkspace events={agentEvents} active={isStreaming && useAgentOrchestration} /></aside>
      </div>

      {showSettings && <SettingsPanel mode={mode} onClose={() => setShowSettings(false)} />}
      {showAuth && isSupabaseConfigured && <AuthModal onClose={() => setShowAuth(false)} />}
    </main>
  );
}
