'use client';

import { MessageSquare, Plus, Trash2, X, User } from 'lucide-react';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import type { Conversation } from '@/lib/types';

interface Props {
  conversations: Conversation[];
  activeId: string | null;
  open: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  user: SupabaseUser | null;
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function ChatSidebar({
  conversations,
  activeId,
  open,
  onClose,
  onSelect,
  onNew,
  onDelete,
  user,
}: Props) {
  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={onClose}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[270px] flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-secondary)] transition-transform duration-200 lg:static lg:translate-x-0 ${
          open ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3 py-3">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-[var(--accent-violet)]" />
            <span className="text-sm font-semibold">Chat History</span>
          </div>
          <button onClick={onClose} className="btn-ghost !p-1 lg:hidden">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-3">
          <button onClick={onNew} className="btn-primary w-full">
            <Plus className="h-4 w-4" /> New Chat
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-3">
          {conversations.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-[var(--text-muted)]">
              No conversations yet.
            </p>
          ) : (
            conversations.map((c) => (
              <div
                key={c.id}
                onClick={() => onSelect(c.id)}
                className={`group flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
                  c.id === activeId
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{c.title}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {c.messages.length} msg · {timeAgo(c.updatedAt)}
                  </p>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(c.id);
                  }}
                  className="shrink-0 rounded p-1 text-[var(--text-muted)] opacity-0 transition-all hover:text-[var(--accent-rose)] group-hover:opacity-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </nav>

        <div className="border-t border-[var(--border-subtle)] px-3 py-3">
          {user ? (
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <User className="h-4 w-4" />
              <span className="truncate">{user.email}</span>
            </div>
          ) : (
            <p className="text-center text-[11px] text-[var(--text-muted)]">
              Sign in to sync chats
            </p>
          )}
        </div>
      </aside>
    </>
  );
}
