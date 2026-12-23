/**
 * chat-store.ts
 * ----------------------------------------------------------------------------
 * Client-side conversation persistence. Conversations are stored in
 * localStorage so chat history survives page reloads and browser restarts.
 * No data leaves the device.
 * ----------------------------------------------------------------------------
 */
import type { Conversation } from './types';

const STORAGE_KEY = 'uriel-conversations-v1';
const MAX_CONVERSATIONS = 50;

/** Creates a fresh, empty conversation thread. */
export function createConversation(): Conversation {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title: 'New chat',
    messages: [],
    createdAt: now,
    updatedAt: now,
    mode: 'browser',
    agentsEnabled: false,
  };
}

/** Loads all persisted conversations (newest first). */
export function loadConversations(): Conversation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as Conversation[]).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

/** Persists conversations, trimming the oldest beyond MAX_CONVERSATIONS. */
export function saveConversations(conversations: Conversation[]): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = [...conversations]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_CONVERSATIONS);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    /* Storage quota exceeded — silently ignore to avoid breaking the chat. */
  }
}
