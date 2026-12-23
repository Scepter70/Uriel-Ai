/**
 * Shared type contracts for the Uriel-AI Multi-Agent Platform.
 * These interfaces decouple the UI layer from the engine layer,
 * enabling consistent streaming, agent orchestration, and RAG memory.
 */

export type EngineMode = 'browser' | 'cloud';

export type AgentRole = 'Planner' | 'Researcher' | 'Coder' | 'Reviewer';

export type AgentEventType = 'thinking' | 'tool' | 'status' | 'message' | 'error';

export type AgentEventStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface AgentEvent {
  id: string;
  agent: AgentRole;
  type: AgentEventType;
  content: string;
  toolName?: string;
  toolInput?: string;
  status: AgentEventStatus;
  timestamp: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: number;
  engine?: EngineMode;
  attachments?: string[];
  isError?: boolean;
}

export interface MemoryDocument {
  id: string;
  name: string;
  sizeBytes: number;
  chunkCount: number;
  embeddedAt: number;
}

export interface StoredApiKeys {
  openrouter?: string;
  groq?: string;
  tavily?: string;
}

/**
 * Options for a single user turn. Note: agent orchestration is decided by the
 * UI (page.tsx) BEFORE calling runAgentWorkflow, so it is intentionally NOT
 * part of this contract.
 */
export interface SendOptions {
  prompt: string;
  history: ChatMessage[];
  mode: EngineMode;
  signal: AbortSignal;
  onToken: (token: string) => void;
  onAgentEvent: (event: AgentEvent) => void;
}
