import type { AgentEvent, AgentRole } from './types';

export const AGENT_PROMPTS: Record<AgentRole, string> = {
  Planner: `You are the PLANNER agent of a multi-agent research system.
Decompose the user's request into a short, ordered list of concrete steps.
Respond ONLY with a numbered list (max 5 steps). Be decisive and specific.`,

  Researcher: `You are the RESEARCHER agent. You have access to a live web-search
tool. Use it to gather authoritative, current information for the plan, then
synthesize the findings into a concise, citation-aware briefing. Never fabricate URLs.`,

  Coder: `You are the CODER agent. Given the plan and the researcher's briefing,
produce a complete, runnable implementation (code block with language tag) or a
concrete artifact. Include brief inline comments. Do not leave placeholders.`,

  Reviewer: `You are the REVIEWER agent. Critically evaluate the plan, research,
and code for correctness, security, and clarity. List any defects, then give a
final PASS or REVISE verdict with one-line justification.`,
};

export const SYNTHESIS_PROMPT = `You are the lead orchestrator. Combine the Planner's
steps, the Researcher's briefing, the Coder's implementation, and the Reviewer's
verdict into ONE polished, self-contained answer for the end user. Use Markdown.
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
