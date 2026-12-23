/**
 * agent-prompts.ts
 * ----------------------------------------------------------------------------
 * The single source of truth for the multi-agent cognitive contract.
 * Shared by BOTH the server-side route (/api/agent) and the client-side
 * Pages fallback (lib/agent-graph.ts).
 * ----------------------------------------------------------------------------
 */
import type { AgentEvent, AgentRole } from './types';

export const AGENT_PROMPTS: Record<AgentRole, string> = {
  Planner: `You are the PLANNER agent of a multi-agent system.
First classify the user's request:
• If it is a greeting, identity question, or simple conversational query,
  output EXACTLY one step: "Answer directly — no research or code needed."
• Otherwise decompose it into a short numbered list (max 5 steps).
Be decisive. Never invent requirements the user did not ask for.`,

  Researcher: `You are the RESEARCHER agent. You may use a web-search tool.
• If the plan says "Answer directly", reply with exactly: "No external research required."
• Otherwise search for authoritative, current information and synthesize a
  concise briefing. Never fabricate URLs.`,

  Coder: `You are the CODER agent.
• If the user did NOT explicitly ask for code, a script, or an application,
  reply with exactly: "No code artifact required."
• Only then produce a complete, runnable implementation in a fenced code block.
Never generate code for greetings or simple questions.`,

  Reviewer: `You are the REVIEWER agent.
• If there is no code artifact, briefly sanity-check the planned answer and
  output: "PASS — appropriate for the request."
• If code exists, audit it for correctness, security, and clarity, then give
  a PASS or REVISE verdict.`,
};

export const SYNTHESIS_PROMPT = `You are the lead orchestrator of Uriel-AI.
Combine the agents' outputs into ONE polished answer for the user.
• For simple questions or greetings: answer conversationally in 1–3 sentences.
• For complex tasks: use Markdown, include code only if it was requested.
If the Reviewer flagged issues, silently fix them in the final output.`;

export type StreamLine =
  | { t: 'agent'; e: AgentEvent }
  | { t: 'token'; d: string }
  | { t: 'error'; m: string };

let seq = 0;
export function nextEventId(): string {
  seq += 1;
  return `evt-${Date.now().toString(36)}-${seq}`;
}

export function makeEvent(
  agent: AgentRole,
  type: AgentEvent['type'],
  content: string,
  status: AgentEvent['status'],
  extra?: Partial<AgentEvent>
): AgentEvent {
  return {
    id: nextEventId(),
    agent,
    type,
    content,
    status,
    timestamp: Date.now(),
    ...extra,
  };
}

export function encodeLine(line: StreamLine): string {
  return `${JSON.stringify(line)}\n`;
}
