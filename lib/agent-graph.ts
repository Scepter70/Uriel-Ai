import { AGENT_PROMPTS, SYNTHESIS_PROMPT, makeEvent } from './agent-prompts';
import { cloudComplete, getStoredKeys, isServerMode, streamCloudChat } from './cloud-llm-engine';
import type { AgentEvent, AgentRole, ChatMessage, SendOptions } from './types';

interface SearchResult {
  query: string;
  snippets: string[];
  urls: string[];
}

interface AgentWorkflowOptions {
  prompt: string;
  history: ChatMessage[];
  mode: 'browser' | 'cloud';
  signal: AbortSignal;
  onToken: (token: string) => void;
  onAgentEvent: (event: AgentEvent) => void;
}

/**
 * runAgentWorkflow orchestrates a multi-agent pipeline:
 *   Planner → Researcher → Coder → Reviewer → Synthesis
 * Each agent produces an event that is streamed back to the UI.
 */
export async function runAgentWorkflow(opts: AgentWorkflowOptions): Promise<void> {
  const { prompt, history, mode, signal, onToken, onAgentEvent } = opts;

  // Helper: run a single agent step using the cloud LLM.
  const runAgent = async (
    agent: AgentRole,
    system: string,
    user: string,
    thinking: string
  ): Promise<string> => {
    const running = makeEvent(agent, 'thinking', thinking, 'running');
    onAgentEvent(running);
    const text = await cloudComplete(
      [
        { id: 'sys', role: 'system', content: system, createdAt: Date.now() },
        { id: 'usr', role: 'user', content: user, createdAt: Date.now() },
      ],
      { signal }
    );
    onAgentEvent({
      ...running,
      content: text.trim() || 'No output.',
      status: 'completed',
      type: 'message',
    });
    return text;
  };

  try {
    // 1. PLANNER — decompose the user's request into a plan.
    const plan = await runAgent(
      'Planner',
      AGENT_PROMPTS.Planner,
      prompt,
      'Decomposing the request into an execution plan...'
    );

    if (signal.aborted) return;

    // 2. RESEARCHER — gather relevant context / snippets.
    const research = await runAgent(
      'Researcher',
      AGENT_PROMPTS.Researcher,
      `User request:\n${prompt}\n\nPlan:\n${plan}`,
      'Searching for relevant information...'
    );

    if (signal.aborted) return;

    // 3. CODER — produce a concrete answer or code.
    const code = await runAgent(
      'Coder',
      AGENT_PROMPTS.Coder,
      `Plan:\n${plan}\n\nResearch:\n${research}`,
      'Drafting the solution...'
    );

    if (signal.aborted) return;

    // 4. REVIEWER — critique and refine.
    const review = await runAgent(
      'Reviewer',
      AGENT_PROMPTS.Reviewer,
      `Draft:\n${code}`,
      'Reviewing for correctness and clarity...'
    );

    if (signal.aborted) return;

    // 5. SYNTHESIS — final polished answer streamed token-by-token.
    const synthesisPrompt = SYNTHESIS_PROMPT
      .replace('{{prompt}}', prompt)
      .replace('{{plan}}', plan)
      .replace('{{research}}', research)
      .replace('{{code}}', code)
      .replace('{{review}}', review);

    const synthesisMessages: ChatMessage[] = [
      { id: 'synth-sys', role: 'system', content: synthesisPrompt, createdAt: Date.now() },
    ];

    if (mode === 'cloud') {
      await streamCloudChat(synthesisMessages, { onToken, signal });
    } else {
      onAgentEvent({
        id: `synth-${Date.now()}`,
        agent: 'Synthesizer' as AgentRole,
        type: 'message',
        status: 'completed',
        content: 'Synthesis complete (browser mode).',
        createdAt: Date.now(),
      });
    }
  } catch (err) {
    if (signal.aborted) return;
    const msg = err instanceof Error ? err.message : 'Unknown agent error';
    onAgentEvent({
      id: `error-${Date.now()}`,
      agent: 'Orchestrator' as AgentRole,
      type: 'error',
      status: 'failed',
      content: msg,
      createdAt: Date.now(),
    });
    onToken(`\n\n⚠️ Agent workflow failed: ${msg}`);
  }
}
